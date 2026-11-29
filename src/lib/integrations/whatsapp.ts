import "server-only";

import twilio from "twilio";
import { getPublicEnv, getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { twilioWhatsappAddress, whatsappPhoneDigits } from "@/lib/whatsapp/twilio";

const TEXT_LIMIT = 4096;
const REQUEST_TIMEOUT_MS = 10_000;

export type WhatsappSendResult = {
  sent: boolean;
  id?: string;
  reason?: "not_configured" | "outside_window" | "invalid_recipient" | "provider_error" | "network_error";
  status?: number;
  errorCode?: string;
  errorTitle?: string;
  retryable?: boolean;
};

export function isWhatsappConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_WHATSAPP_NUMBER);
}

export function whatsappRecipient(to: string): string {
  return whatsappPhoneDigits(to);
}

export function isCustomerServiceWindowOpen(expiresAt: string | Date | null | undefined): boolean {
  if (!expiresAt) return false;
  const time = typeof expiresAt === "string" ? new Date(expiresAt).getTime() : expiresAt.getTime();
  return Number.isFinite(time) && time > Date.now();
}

function twilioClient() {
  const env = getServerEnv();
  return twilio(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN, {
    timeout: REQUEST_TIMEOUT_MS,
    autoRetry: false,
  });
}

function providerError(error: unknown): Omit<WhatsappSendResult, "sent" | "reason"> {
  if (typeof error !== "object" || error === null) return { retryable: true };
  const value = error as { status?: unknown; code?: unknown; message?: unknown };
  const status = typeof value.status === "number" ? value.status : undefined;
  const errorCode = value.code !== undefined && value.code !== null ? String(value.code) : undefined;
  const errorTitle =
    typeof value.message === "string" ? value.message.slice(0, 200) : undefined;
  return {
    status,
    errorCode,
    errorTitle,
    retryable: status === undefined || status === 429 || status >= 500,
  };
}

type TwilioMessagePayload = {
  body?: string;
  contentSid?: string;
  contentVariables?: string;
};

async function sendMessage(to: string, payload: TwilioMessagePayload): Promise<WhatsappSendResult> {
  const env = getServerEnv();
  if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !env.TWILIO_WHATSAPP_NUMBER) {
    return { sent: false, reason: "not_configured" };
  }

  const recipient = whatsappRecipient(to);
  if (!/^[1-9][0-9]{6,14}$/.test(recipient)) {
    return { sent: false, reason: "invalid_recipient" };
  }

  const from = twilioWhatsappAddress(env.TWILIO_WHATSAPP_NUMBER);
  if (!from) return { sent: false, reason: "not_configured" };

  try {
    const message = await twilioClient().messages.create({
      from,
      to: twilioWhatsappAddress(recipient),
      ...payload,
      statusCallback: `${getPublicEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/api/whatsapp`,
    });

    if (message.status === "failed" || message.errorCode) {
      logger.warn("whatsapp.send_failed", {
        status: message.status,
        code: message.errorCode,
      });
      return {
        sent: false,
        reason: "provider_error",
        errorCode: message.errorCode ? String(message.errorCode) : undefined,
        errorTitle: message.errorMessage?.slice(0, 200) ?? "Twilio rejected the message",
        retryable: false,
      };
    }

    return { sent: true, id: message.sid };
  } catch (error) {
    const details = providerError(error);
    logger.error("whatsapp.send_error", { ...details, error });
    return { sent: false, reason: details.status === undefined ? "network_error" : "provider_error", ...details };
  }
}

/**
 * Free-form replies are only legal inside the 24-hour customer-service window
 * opened by the user's last inbound message. Callers must supply that window;
 * there is deliberately no "send anyway" default.
 */
export async function sendWhatsappText(
  to: string,
  body: string,
  options: { customerServiceWindowExpiresAt: string | Date },
): Promise<WhatsappSendResult> {
  if (!isCustomerServiceWindowOpen(options.customerServiceWindowExpiresAt)) {
    return { sent: false, reason: "outside_window" };
  }

  const text = body.trim().slice(0, TEXT_LIMIT);
  if (!text) return { sent: false, reason: "provider_error", errorTitle: "Empty message" };

  return sendMessage(to, { body: text });
}

/**
 * Twilio Content templates are allowed outside the 24-hour window. Variables
 * are positional (`1`..`n`) in the template's approved body.
 */
export async function sendWhatsappTemplate(
  to: string,
  options: { contentSid: string; variables: string[] },
): Promise<WhatsappSendResult> {
  if (!options.contentSid) return { sent: false, reason: "not_configured" };
  const contentVariables = Object.fromEntries(
    options.variables.map((value, index) => [String(index + 1), value]),
  );
  return sendMessage(to, {
    contentSid: options.contentSid,
    contentVariables: JSON.stringify(contentVariables),
  });
}

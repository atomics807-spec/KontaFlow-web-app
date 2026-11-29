import twilio from "twilio";
import type { WhatsappInboundMessage, WhatsappMetadata, WhatsappStatus } from "@/lib/whatsapp/payload";

export type TwilioWhatsappEvent =
  | {
      kind: "message";
      message: WhatsappInboundMessage;
      metadata: WhatsappMetadata;
      displayName?: string;
    }
  | {
      kind: "status";
      status: WhatsappStatus;
      metadata: WhatsappMetadata;
    }
  | { kind: "ignored"; reason: string };

export function whatsappPhoneDigits(value: string | null | undefined): string {
  return (value ?? "").replace(/^whatsapp:/i, "").replace(/[^\d]/g, "");
}

export function twilioWhatsappAddress(value: string | null | undefined): string {
  const digits = whatsappPhoneDigits(value);
  return digits ? `whatsapp:+${digits}` : "";
}

export function parseTwilioWhatsappWebhook(params: Record<string, string>): TwilioWhatsappEvent {
  const messageSid = (params.MessageSid ?? params.SmsMessageSid ?? params.SmsSid ?? "").trim();
  const from = whatsappPhoneDigits(params.From ?? params.WaId);
  const to = whatsappPhoneDigits(params.To);
  const metadata: WhatsappMetadata = {
    display_phone_number: to || undefined,
    phone_number_id: to || undefined,
  };

  const rawStatus =
    params.MessageStatus ??
    (params.Body === undefined && params.NumMedia === undefined ? params.SmsStatus : undefined);
  if (rawStatus) {
    if (!messageSid) return { kind: "ignored", reason: "missing_message_sid" };
    const normalized = rawStatus.trim().toLowerCase();
    const status =
      normalized === "undelivered" || normalized === "canceled" || normalized === "failed"
        ? "failed"
        : normalized === "read"
          ? "read"
          : normalized === "delivered"
            ? "delivered"
            : normalized === "sent" || normalized === "accepted"
              ? "sent"
              : "queued";
    const errorCode = (params.ErrorCode ?? "").trim();
    const errorTitle = (params.ErrorMessage ?? "").trim();
    return {
      kind: "status",
      metadata: {
        display_phone_number: from || to || undefined,
        phone_number_id: from || to || undefined,
      },
      status: {
        id: messageSid,
        status,
        timestamp: String(Math.floor(Date.now() / 1000)),
        recipient_id: to || undefined,
        ...(errorCode && errorCode !== "0"
          ? { errors: [{ code: Number(errorCode) || undefined, title: errorTitle || undefined }] }
          : {}),
      },
    };
  }

  if (!messageSid) return { kind: "ignored", reason: "missing_message_sid" };
  if (!from) return { kind: "ignored", reason: "missing_sender" };

  const body = params.Body;
  const hasMedia = Number(params.NumMedia ?? 0) > 0;
  return {
    kind: "message",
    metadata,
    displayName: params.ProfileName?.trim() || undefined,
    message: {
      id: messageSid,
      from,
      timestamp: String(Math.floor(Date.now() / 1000)),
      type: body?.trim() ? "text" : hasMedia ? "image" : "text",
      ...(body !== undefined ? { text: { body } } : {}),
    },
  };
}

export function twilioWebhookUrl(baseUrl: string): string {
  return new URL("/api/whatsapp", baseUrl).toString();
}

export function verifyTwilioRequest(params: {
  authToken: string | null | undefined;
  signature: string | null;
  url: string;
  form: Record<string, string>;
  signatureSettings?: string | null;
}): boolean {
  if (!params.authToken || !params.signature) return false;
  try {
    const algorithm = twilio.getSignatureAlgorithm(params.signatureSettings ?? undefined);
    return twilio.validateRequest(
      params.authToken,
      params.signature,
      params.url,
      params.form,
      algorithm,
    );
  } catch {
    return false;
  }
}

import { getPublicEnv, getServerEnv } from "@/lib/env";
import { hasServiceRole } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import { processWhatsappInboundMessage, processWhatsappStatus } from "@/lib/whatsapp/processor";
import {
  parseTwilioWhatsappWebhook,
  twilioWebhookUrl,
  verifyTwilioRequest,
} from "@/lib/whatsapp/twilio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1_000_000;

export async function POST(request: Request) {
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return new Response("Payload too large", { status: 413 });
  }

  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
    logger.warn("whatsapp.payload_too_large");
    return new Response("Payload too large", { status: 413 });
  }

  const env = getServerEnv();
  if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !env.TWILIO_WHATSAPP_NUMBER) {
    logger.error("whatsapp.twilio_missing");
    return new Response("Not configured", { status: 503 });
  }
  if (!hasServiceRole()) {
    logger.error("whatsapp.service_role_missing");
    return new Response("Not configured", { status: 503 });
  }

  const form = Object.fromEntries(new URLSearchParams(raw)) as Record<string, string>;
  if (
    !verifyTwilioRequest({
      authToken: env.TWILIO_AUTH_TOKEN,
      signature: request.headers.get("x-twilio-signature"),
      url: twilioWebhookUrl(getPublicEnv().NEXT_PUBLIC_APP_URL),
      form,
      signatureSettings: request.headers.get("x-twilio-webhooks-signature-settings"),
    })
  ) {
    logger.warn("whatsapp.bad_signature");
    return new Response("Forbidden", { status: 403 });
  }

  const event = parseTwilioWhatsappWebhook(form);
  if (event.kind === "ignored") {
    logger.warn("whatsapp.ignored_payload", { reason: event.reason });
    return new Response("OK", { status: 200, headers: { "cache-control": "no-store" } });
  }

  const result =
    event.kind === "status"
      ? await processWhatsappStatus({
          status: event.status,
          metadata: event.metadata,
        })
      : await processWhatsappInboundMessage({
          message: event.message,
          metadata: event.metadata,
          displayName: event.displayName,
        });

  if (result.retryable) {
    return new Response("Retry", { status: 500, headers: { "cache-control": "no-store" } });
  }
  return new Response("OK", { status: 200, headers: { "cache-control": "no-store" } });
}

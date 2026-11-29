import twilio from "twilio";
import { describe, expect, it } from "vitest";
import { parseWhatsappIntent } from "@/lib/whatsapp/commands";
import { messageText, statusRank } from "@/lib/whatsapp/payload";
import {
  parseTwilioWhatsappWebhook,
  twilioWhatsappAddress,
  verifyTwilioRequest,
  whatsappPhoneDigits,
} from "@/lib/whatsapp/twilio";

describe("WhatsApp command router", () => {
  it("recognises the promised English commands", () => {
    expect(parseWhatsappIntent("I spent 500 on transport.")).toEqual({ intent: "record" });
    expect(parseWhatsappIntent("Show my sales today.")).toEqual({ intent: "sales_today" });
    expect(parseWhatsappIntent("Generate my weekly report.")).toEqual({ intent: "weekly_report" });
    expect(parseWhatsappIntent("How much do customers owe me?")).toEqual({ intent: "receivables" });
    expect(parseWhatsappIntent("Cash on hand")).toEqual({ intent: "cash" });
    expect(parseWhatsappIntent("help")).toEqual({ intent: "help" });
  });

  it("recognises French and Pidgin variants", () => {
    expect(parseWhatsappIntent("J'ai dépensé 500 pour le transport.")).toEqual({ intent: "record" });
    expect(parseWhatsappIntent("Montre mes ventes aujourd'hui")).toEqual({ intent: "sales_today" });
    expect(parseWhatsappIntent("Génère mon rapport hebdomadaire")).toEqual({ intent: "weekly_report" });
    expect(parseWhatsappIntent("Combien les clients me doivent ?")).toEqual({ intent: "receivables" });
    expect(parseWhatsappIntent("I spend 500 on transport")).toEqual({ intent: "record" });
  });

  it("extracts a six-digit link code only in the verify form", () => {
    expect(parseWhatsappIntent("VERIFY 123456")).toEqual({ intent: "verify", code: "123456" });
    expect(parseWhatsappIntent("VERIFY 123456.")).toEqual({ intent: "verify", code: "123456" });
    expect(parseWhatsappIntent("verify: 654321")).toEqual({ intent: "verify", code: "654321" });
    expect(parseWhatsappIntent("VERIFY 12345")).toEqual({ intent: "unknown" });
  });

  it("does not treat questions as new records or supplier debts as receivables", () => {
    expect(parseWhatsappIntent("How much did I spend on transport?")).toEqual({ intent: "unknown" });
    expect(parseWhatsappIntent("How much do I owe suppliers?")).toEqual({ intent: "unknown" });
  });

  it("handles consent keywords even with punctuation or a suffix", () => {
    expect(parseWhatsappIntent("STOP")).toEqual({ intent: "stop" });
    expect(parseWhatsappIntent("Stop.")).toEqual({ intent: "stop" });
    expect(parseWhatsappIntent("stop sending messages")).toEqual({ intent: "stop" });
    expect(parseWhatsappIntent("START")).toEqual({ intent: "start" });
    expect(parseWhatsappIntent("start again")).toEqual({ intent: "start" });
  });
});

describe("Twilio WhatsApp webhook", () => {
  it("extracts Body and From from an inbound form", () => {
    const event = parseTwilioWhatsappWebhook({
      MessageSid: "SM123",
      AccountSid: "AC123",
      From: "whatsapp:+237677777777",
      To: "whatsapp:+14155238886",
      Body: "I spent 500 for transport and 700 for food",
      ProfileName: "Awa",
      WaId: "237677777777",
      NumMedia: "0",
    });

    expect(event.kind).toBe("message");
    if (event.kind !== "message") return;
    expect(event.message.id).toBe("SM123");
    expect(event.message.from).toBe("237677777777");
    expect(messageText(event.message)).toBe("I spent 500 for transport and 700 for food");
    expect(event.metadata.display_phone_number).toBe("14155238886");
    expect(event.displayName).toBe("Awa");
  });

  it("recognises Twilio delivery callbacks", () => {
    const event = parseTwilioWhatsappWebhook({
      MessageSid: "SM456",
      MessageStatus: "delivered",
      To: "whatsapp:+237677777777",
      From: "whatsapp:+14155238886",
    });

    expect(event.kind).toBe("status");
    if (event.kind !== "status") return;
    expect(event.status.id).toBe("SM456");
    expect(event.status.status).toBe("delivered");
    expect(event.status.recipient_id).toBe("237677777777");
  });

  it("normalises undelivered callbacks to failed", () => {
    const event = parseTwilioWhatsappWebhook({
      MessageSid: "SM789",
      MessageStatus: "undelivered",
      ErrorCode: "63016",
      ErrorMessage: "Outside the allowed window",
      To: "whatsapp:+237677777777",
    });

    expect(event.kind).toBe("status");
    if (event.kind !== "status") return;
    expect(event.status.status).toBe("failed");
    expect(event.status.errors?.[0]?.code).toBe(63016);
  });

  it("ignores forms without a message id", () => {
    expect(parseTwilioWhatsappWebhook({ Body: "hello" })).toEqual({
      kind: "ignored",
      reason: "missing_message_sid",
    });
  });

  it("normalises phone numbers for Twilio addresses", () => {
    expect(whatsappPhoneDigits("whatsapp:+237 677-77-77-77")).toBe("237677777777");
    expect(twilioWhatsappAddress("+237 677-77-77-77")).toBe("whatsapp:+237677777777");
  });

  it("orders delivery states without regressing", () => {
    expect(statusRank("read")).toBeGreaterThan(statusRank("delivered"));
    expect(statusRank("failed")).toBeGreaterThan(statusRank("read"));
    expect(statusRank("queued")).toBeLessThan(statusRank("sent"));
  });
});

describe("Twilio signature verification", () => {
  const authToken = "twilio-auth-token";
  const url = "https://app.kontaflow.com/api/whatsapp";
  const form = {
    MessageSid: "SM123",
    From: "whatsapp:+237677777777",
    To: "whatsapp:+14155238886",
    Body: "I spent 500 for transport",
  };

  it("accepts a signature generated by Twilio over the full URL and form", () => {
    const signature = twilio.getExpectedTwilioSignature(authToken, url, form);
    expect(
      verifyTwilioRequest({ authToken, signature, url, form }),
    ).toBe(true);
  });

  it("rejects changed parameters, a wrong token, and missing values", () => {
    const signature = twilio.getExpectedTwilioSignature(authToken, url, form);
    expect(
      verifyTwilioRequest({ authToken, signature, url, form: { ...form, Body: "tampered" } }),
    ).toBe(false);
    expect(
      verifyTwilioRequest({ authToken: "wrong", signature, url, form }),
    ).toBe(false);
    expect(verifyTwilioRequest({ authToken, signature: null, url, form })).toBe(false);
    expect(verifyTwilioRequest({ authToken: null, signature, url, form })).toBe(false);
  });
});

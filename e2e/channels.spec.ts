import twilio from "twilio";
import { expect, test } from "@playwright/test";

const USSD_TOKEN = "e2e-ussd-token";
const TWILIO_AUTH_TOKEN = "e2e-twilio-token";
const WHATSAPP_URL = "http://localhost:3000/api/whatsapp";

test("USSD rejects a bad callback token and answers an unlinked number", async ({ request }) => {
  const denied = await request.post("/api/ussd?token=wrong", {
    form: { sessionId: "session-1", phoneNumber: "+237600000000", text: "", serviceCode: "*123#" },
  });
  expect(denied.status()).toBe(403);

  const response = await request.post(`/api/ussd?token=${USSD_TOKEN}`, {
    form: { sessionId: "session-2", phoneNumber: "+237600000001", text: "", serviceCode: "*123#" },
  });
  expect(response.status()).toBe(200);
  const body = await response.text();
  expect(body.startsWith("END ")).toBe(true);
  expect(body.toLowerCase()).toContain("link");
});

test("WhatsApp accepts only Twilio-signed form callbacks", async ({ request }) => {
  const challenge = await request.get("/api/whatsapp");
  expect(challenge.status()).toBe(405);

  const form = {
    MessageSid: `SM${Date.now()}`,
    MessageStatus: "delivered",
    To: "whatsapp:+237600000000",
    From: "whatsapp:+14155238886",
  };

  const missing = await request.post("/api/whatsapp", { form });
  expect(missing.status()).toBe(403);

  const forged = await request.post("/api/whatsapp", {
    form,
    headers: { "x-twilio-signature": "deadbeef" },
  });
  expect(forged.status()).toBe(403);

  const signature = twilio.getExpectedTwilioSignature(TWILIO_AUTH_TOKEN, WHATSAPP_URL, form);
  const accepted = await request.post("/api/whatsapp", {
    form,
    headers: { "x-twilio-signature": signature },
  });
  expect(accepted.status()).toBe(200);
  expect(await accepted.text()).toBe("OK");
});

export type WhatsappMetadata = {
  display_phone_number?: string;
  phone_number_id?: string;
};

export type WhatsappInboundMessage = {
  from?: string;
  id?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
};

export type WhatsappStatus = {
  id?: string;
  status?: string;
  timestamp?: string;
  recipient_id?: string;
  conversation?: { id?: string; expiration_timestamp?: string; origin?: { type?: string } };
  pricing?: { billable?: boolean; pricing_model?: string; category?: string };
  errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[];
};

export function messageText(message: WhatsappInboundMessage): string | null {
  const text = message.text?.body;
  return typeof text === "string" && text.trim().length > 0 ? text.trim() : null;
}

export function statusRank(status: string | null | undefined): number {
  switch (status) {
    case "failed":
      return 50;
    case "read":
      return 40;
    case "delivered":
      return 30;
    case "sent":
    case "accepted":
      return 20;
    case "queued":
      return 5;
    case "received":
    case "processed":
      return 10;
    default:
      return 0;
  }
}

export function statusError(status: WhatsappStatus): { code: string | null; title: string | null } {
  const error = status.errors?.[0];
  if (!error) return { code: null, title: null };
  return {
    code: error.code ? String(error.code) : null,
    title: (error.title || error.message || error.error_data?.details || "").slice(0, 300) || null,
  };
}

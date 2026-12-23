import "server-only";

/**
 * The single place that talks to a WhatsApp provider. None is connected at the moment, so every send reports
 * NO_PROVIDER. See src/lib/whatsapp/sending.ts for the switch that goes with it.
 */

export const NO_PROVIDER_CODE = "NO_PROVIDER";

export interface WhatsAppSendResult {
  success: boolean;
  message?: string;
  code?: string | number;
}

export interface WhatsAppTemplateHeader {
  type: "text" | "image" | "document" | "video";
  text?: string;
  image?: { link: string };
  document?: { link: string; filename?: string };
}

export interface SendWhatsAppTemplateOptions {
  recipientPhone: string;
  templateName: string;
  languageCode?: string;
  bodyParameters?: string[];
  headerParameter?: WhatsAppTemplateHeader;
  /** Text for the first URL/copy-code button (Meta authentication templates need the code here too). */
  buttonParameter?: string;
}

const NOT_CONNECTED: WhatsAppSendResult = {
  success: false,
  code: NO_PROVIDER_CODE,
  message: "No WhatsApp provider is connected.",
};

export async function sendWhatsAppTextMessage(options: { recipientPhone: string; text: string }): Promise<WhatsAppSendResult> {
  void options;
  return NOT_CONNECTED;
}

export async function sendWhatsAppTemplate(options: SendWhatsAppTemplateOptions): Promise<WhatsAppSendResult> {
  void options;
  return NOT_CONNECTED;
}

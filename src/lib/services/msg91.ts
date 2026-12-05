import "server-only";

/**
 * MSG91 Cloud Communication Service
 * Handles TRAI/DLT-compliant SMS, Multi-Channel SendOTP (WhatsApp -> SMS fallback),
 * and Official Meta WhatsApp Business API messages.
 */

const MSG91_BASE_URL = "https://control.msg91.com/api/v5";

export interface Msg91Config {
  authKey: string;
  senderId?: string;
  otpTemplateId?: string;
  integratedWhatsAppNumber?: string;
}

export function getMsg91Config(): Msg91Config {
  return {
    // No hardcoded fallback: the key must come from the environment.
    // isMsg91Configured() returns false when it is missing.
    authKey: process.env.MSG91_AUTH_KEY || process.env.MSG91_AUTHKEY || "",
    senderId: process.env.MSG91_SENDER_ID,
    otpTemplateId: process.env.MSG91_OTP_TEMPLATE_ID,
    integratedWhatsAppNumber:
      process.env.MSG91_WHATSAPP_INTEGRATED_NUMBER || "15558231801",
  };
}

export function isMsg91Configured(): boolean {
  const { authKey } = getMsg91Config();
  return Boolean(authKey && authKey.length > 10);
}

/**
 * Normalize phone number to international format without leading +
 * Example: "+91 98765 43210" -> "919876543210"
 */
export function formatPhoneForMsg91(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  // If 10-digit Indian number without country code, prefix 91
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

/**
 * True when the recipient is the very number the message would be sent from. WhatsApp cannot deliver a message
 * from a number to itself: Meta rejects it with error 100 ("invalid parameter"), and repeated rejections count
 * against the number's health, so such a send must never reach MSG91.
 */
export function isSelfRecipient(recipientPhone: string, senderPhone: string): boolean {
  const a = formatPhoneForMsg91(recipientPhone);
  const b = formatPhoneForMsg91(senderPhone);
  return a.length >= 10 && a === b;
}

export const SELF_RECIPIENT_CODE = "SELF_RECIPIENT";
const SELF_RECIPIENT_MESSAGE = "Recipient is the sending number itself, so nothing was sent.";

export interface SendOtpOptions {
  phone: string;
  templateId?: string;
  otp?: string;
  otpLength?: number;
  otpExpiryMinutes?: number;
  extraVariables?: Record<string, string>;
}

export interface Msg91ApiResponse {
  success: boolean;
  message?: string;
  type?: string;
  code?: string | number;
  raw?: unknown;
}

/**
 * Send an OTP via MSG91 SendOTP API (Supports multi-channel fallback)
 */
export async function sendMsg91Otp({
  phone,
  templateId,
  otp,
  otpLength = 6,
  otpExpiryMinutes = 10,
  extraVariables = {},
}: SendOtpOptions): Promise<Msg91ApiResponse> {
  const { authKey, otpTemplateId } = getMsg91Config();
  if (!authKey) {
    return { success: false, message: "MSG91_AUTH_KEY is not configured" };
  }

  const activeTemplateId = templateId || otpTemplateId;
  const formattedMobile = formatPhoneForMsg91(phone);

  const queryParams = new URLSearchParams({
    mobile: formattedMobile,
    otp_length: otpLength.toString(),
    otp_expiry: otpExpiryMinutes.toString(),
  });

  if (activeTemplateId) {
    queryParams.set("template_id", activeTemplateId);
  }
  if (otp) {
    queryParams.set("otp", otp);
  }

  const url = `${MSG91_BASE_URL}/otp?${queryParams.toString()}`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        authkey: authKey,
        "content-type": "application/json",
      },
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify({
        ...extraVariables,
        ...(otp ? { otp } : {}),
      }),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok || data.type === "error") {
      return {
        success: false,
        message: data.message || `MSG91 OTP request failed with status ${res.status}`,
        code: data.code || res.status,
        raw: data,
      };
    }

    return {
      success: true,
      message: data.message || "OTP sent successfully via MSG91",
      type: data.type || "success",
      raw: data,
    };
  } catch (error) {
    const errMessage = error instanceof Error ? error.message : "Unknown error";
    return {
      success: false,
      message: `Network failure connecting to MSG91: ${errMessage}`,
    };
  }
}

/**
 * Verify an OTP entered by the user with MSG91
 */
export async function verifyMsg91Otp({
  phone,
  otp,
}: {
  phone: string;
  otp: string;
}): Promise<Msg91ApiResponse> {
  const { authKey } = getMsg91Config();
  if (!authKey) {
    return { success: false, message: "MSG91_AUTH_KEY is not configured" };
  }

  const formattedMobile = formatPhoneForMsg91(phone);
  const queryParams = new URLSearchParams({
    mobile: formattedMobile,
    otp: otp.trim(),
  });

  const url = `${MSG91_BASE_URL}/otp/verify?${queryParams.toString()}`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        authkey: authKey,
      },
      signal: AbortSignal.timeout(6000),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok || data.type === "error") {
      return {
        success: false,
        message: data.message || "Invalid or expired OTP",
        code: data.code || res.status,
        raw: data,
      };
    }

    return {
      success: true,
      message: data.message || "OTP verified successfully",
      type: data.type || "success",
      raw: data,
    };
  } catch (error) {
    const errMessage = error instanceof Error ? error.message : "Unknown error";
    return {
      success: false,
      message: `Failed to verify OTP with MSG91: ${errMessage}`,
    };
  }
}

/**
 * Retry or Fallback OTP (Resend as voice call or retry SMS)
 */
export async function retryMsg91Otp({
  phone,
  retryType = "voice",
}: {
  phone: string;
  retryType?: "voice" | "text";
}): Promise<Msg91ApiResponse> {
  const { authKey } = getMsg91Config();
  if (!authKey) {
    return { success: false, message: "MSG91_AUTH_KEY is not configured" };
  }

  const formattedMobile = formatPhoneForMsg91(phone);
  const queryParams = new URLSearchParams({
    mobile: formattedMobile,
    retrytype: retryType,
  });

  const url = `${MSG91_BASE_URL}/otp/retry?${queryParams.toString()}`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { authkey: authKey },
      signal: AbortSignal.timeout(6000),
    });

    const data = await res.json().catch(() => ({}));
    return {
      success: res.ok && data.type !== "error",
      message: data.message || (res.ok ? "Retry initiated" : "Retry failed"),
      raw: data,
    };
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Retry failed",
    };
  }
}

export interface WhatsAppTemplateParameter {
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
  headerParameter?: WhatsAppTemplateParameter;
  /** Text for the first URL/copy-code button (Meta authentication templates need the code here too). */
  buttonParameter?: string;
  integratedNumber?: string;
}

/**
 * Send an Official Meta WhatsApp Business Template Message via MSG91
 */
export async function sendMsg91WhatsAppTemplate({
  recipientPhone,
  templateName,
  languageCode = "en",
  bodyParameters = [],
  headerParameter,
  buttonParameter,
  integratedNumber,
}: SendWhatsAppTemplateOptions): Promise<Msg91ApiResponse> {
  const { authKey, integratedWhatsAppNumber } = getMsg91Config();
  const activeNumber = integratedNumber || integratedWhatsAppNumber;

  if (!authKey) {
    return { success: false, message: "MSG91_AUTH_KEY is not configured" };
  }
  if (!activeNumber) {
    return {
      success: false,
      message: "MSG91_WHATSAPP_INTEGRATED_NUMBER is required for WhatsApp messaging",
    };
  }

  const formattedRecipient = formatPhoneForMsg91(recipientPhone);
  const formattedSender = formatPhoneForMsg91(activeNumber);

  if (isSelfRecipient(recipientPhone, activeNumber)) {
    return { success: false, code: SELF_RECIPIENT_CODE, message: SELF_RECIPIENT_MESSAGE };
  }

  const components: Array<Record<string, unknown>> = [];

  if (headerParameter) {
    components.push({
      type: "header",
      parameters: [headerParameter],
    });
  }

  if (bodyParameters.length > 0) {
    components.push({
      type: "body",
      parameters: bodyParameters.map((val) => ({
        type: "text",
        text: val,
      })),
    });
  }

  if (buttonParameter) {
    components.push({
      type: "button",
      sub_type: "url",
      index: "0",
      parameters: [{ type: "text", text: buttonParameter }],
    });
  }

  const payload = {
    integrated_number: formattedSender,
    content_type: "template",
    payload: {
      to: formattedRecipient,
      type: "template",
      template: {
        name: templateName,
        language: { code: languageCode },
        components,
      },
    },
  };

  const url = `${MSG91_BASE_URL}/whatsapp/whatsapp-outbound-message/`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        authkey: authKey,
        "content-type": "application/json",
      },
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok || data.status === "fail" || data.type === "error" || data.hasError) {
      console.error("[sendMsg91WhatsAppTemplate] Gateway error:", {
        status: res.status,
        data,
      });
      return {
        success: false,
        message: data.message || data.errors || "WhatsApp message failed to dispatch",
        code: data.code || res.status,
        raw: data,
      };
    }

    return {
      success: true,
      message: "WhatsApp template message queued successfully",
      raw: data,
    };
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "WhatsApp dispatch error",
    };
  }
}

export interface SendWhatsAppTextMessageOptions {
  recipientPhone: string;
  text: string;
  integratedNumber?: string;
}

/**
 * Send a direct WhatsApp text message (during an active 24-hr session) via MSG91 WhatsApp Outbound API
 */
export async function sendMsg91WhatsAppTextMessage({
  recipientPhone,
  text,
  integratedNumber,
}: SendWhatsAppTextMessageOptions): Promise<Msg91ApiResponse> {
  const { authKey, integratedWhatsAppNumber } = getMsg91Config();
  const activeNumber = integratedNumber || integratedWhatsAppNumber || "15558231801";

  if (!authKey) {
    return { success: false, message: "MSG91_AUTH_KEY is not configured" };
  }

  const formattedRecipient = formatPhoneForMsg91(recipientPhone);
  const formattedSender = formatPhoneForMsg91(activeNumber);

  if (isSelfRecipient(recipientPhone, activeNumber)) {
    return { success: false, code: SELF_RECIPIENT_CODE, message: SELF_RECIPIENT_MESSAGE };
  }

  const payload = {
    integrated_number: formattedSender,
    recipient_number: formattedRecipient,
    content_type: "text",
    text,
  };

  const queryParams = new URLSearchParams({
    integrated_number: formattedSender,
    recipient_number: formattedRecipient,
    content_type: "text",
    text,
  });

  const url = `${MSG91_BASE_URL}/whatsapp/whatsapp-outbound-message/?${queryParams.toString()}`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        authkey: authKey,
        accept: "application/json",
        "content-type": "application/json",
      },
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok || data.status === "fail" || data.type === "error" || data.hasError) {
      console.error("[sendMsg91WhatsAppTextMessage] Gateway error:", {
        status: res.status,
        data,
      });
      return {
        success: false,
        message: data.message || data.errors || "WhatsApp text message failed to dispatch",
        code: data.code || res.status,
        raw: data,
      };
    }

    return {
      success: true,
      message: "WhatsApp text message dispatched successfully",
      raw: data,
    };
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "WhatsApp text dispatch error",
    };
  }
}


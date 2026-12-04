import { CSC_WHATSAPP_FOOTER } from "../utils/message-template.js";

export const CSC_COMMUNITY_LINKS = {
  whatsappGroup: "https://chat.whatsapp.com/EsMyFEUTzT0G3MpMLkUNhB?s=cl&p=a&iam=2",
  instagram: "https://www.instagram.com/coimbatorestartupcommunity/",
  linkedin: "https://www.linkedin.com/in/csc-coimbatore-startup-community-b27b0b44b?utm_source=share_via&utm_content=profile&utm_medium=member_android",
  techEmail: "hello@logicintelligencetechnologies.in",
  adminEmail: "coimbatorestartupcommunity@gmail.com",
  contactUrl: "https://csc.logicintelligencetechnologies.in/contact",
  portalUrl: "https://csc.logicintelligencetechnologies.in",
} as const;

export type SupportedLanguage = "en" | "tanglish";

/**
 * Formats the Official Coimbatore Startup Community (CSC Circle) WhatsApp Group
 * onboarding invitation, engagement guidelines, social links, and security/feedback channels.
 */
export function formatCommunityHubInvitation(language: SupportedLanguage = "en"): string {

  if (language === "tanglish") {
    return (
      `🚀 *Join Coimbatore Startup Community (CSC Circle) Official WhatsApp Group!*\n\n` +
      `Namma Coimbatore-oda active founder & builder ecosystem-la ungalai anbudan varaverkirom!\n\n` +
      `🔗 *CSC WhatsApp Group Link:*\n${CSC_COMMUNITY_LINKS.whatsappGroup}\n\n` +
      `🌟 *Group-la join pannadhukku approm:*\n` +
      `• *Self-Introduction Kudunga:* Unga name, startup / venture idea, and unga vision pathi introduce pannunga.\n` +
      `• *Active-ah Engage & Network Pannunga:* Co-founders, mentors & builders kooda discuss panni collaborate pannunga.\n` +
      `• *Opportunities Share Pannunga:* Hiring updates, startup milestones & collaboration opportunities-ah share pannunga.\n\n` +
      `📱 *Follow Our Social Channels:*\n` +
      `• *Instagram:* ${CSC_COMMUNITY_LINKS.instagram}\n` +
      `• *LinkedIn:* ${CSC_COMMUNITY_LINKS.linkedin}\n\n` +
      `🛡️ *Feedback, Insights & Security Support:*\n` +
      `Unga insights, feedback or security issues edhavadhu report pannanum-na, engaloda team-ku mail pannunga:\n` +
      `📧 Email: ${CSC_COMMUNITY_LINKS.techEmail} / ${CSC_COMMUNITY_LINKS.adminEmail}\n` +
      `🌐 Contact Page: ${CSC_COMMUNITY_LINKS.contactUrl}\n\n` +
      CSC_WHATSAPP_FOOTER
    );
  }

  // Default English
  return (
    `🚀 *Join the Coimbatore Startup Community (CSC Circle) Official WhatsApp Group!*\n\n` +
    `We are delighted to invite you to our vibrant founder and creator ecosystem. Connect, build, and grow alongside fellow entrepreneurs in Coimbatore!\n\n` +
    `🔗 *Join CSC WhatsApp Group:*\n${CSC_COMMUNITY_LINKS.whatsappGroup}\n\n` +
    `🌟 *What to do when you join:*\n` +
    `• *Introduce Yourself:* Share your name, your venture/startup idea, and what you are building.\n` +
    `• *Engage & Network:* Discuss ideas, seek collaborations, exchange industry insights, and meet mentors.\n` +
    `• *Share Opportunities:* Post milestones, hiring requests, or collaborative project opportunities.\n\n` +
    `📱 *Follow Our Official Social Channels:*\n` +
    `• *Instagram:* ${CSC_COMMUNITY_LINKS.instagram}\n` +
    `• *LinkedIn:* ${CSC_COMMUNITY_LINKS.linkedin}\n\n` +
    `🛡️ *Feedback, Insights & Security Inquiries:*\n` +
    `Have ecosystem suggestions, feedback, or need to report a security/technical issue? Reach out directly to our team:\n` +
    `📧 Email: ${CSC_COMMUNITY_LINKS.techEmail} / ${CSC_COMMUNITY_LINKS.adminEmail}\n` +
    `🌐 Web Portal: ${CSC_COMMUNITY_LINKS.contactUrl}\n\n` +
    CSC_WHATSAPP_FOOTER
  );
}

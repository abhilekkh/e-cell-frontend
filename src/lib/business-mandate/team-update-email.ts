import "server-only";

import { createTransport } from "nodemailer";
import { z } from "zod";

const recipient = z.object({ email: z.string().trim().toLowerCase().email() });
const MAX_RECIPIENTS_PER_MESSAGE = 50;

export function getTeamUpdateRecipients(teams: { members?: unknown }[]) {
  const emails = new Set<string>();

  for (const team of teams) {
    if (!Array.isArray(team?.members)) continue;
    for (const member of team.members) {
      const parsed = recipient.safeParse(member);
      if (parsed.success) emails.add(parsed.data.email);
    }
  }

  return [...emails];
}

export function getTeamUpdateMailConfig() {
  const user = process.env.BUSINESS_MANDATE_SMTP_USER?.trim();
  const pass = process.env.BUSINESS_MANDATE_SMTP_APP_PASSWORD?.replace(
    /\s/g,
    "",
  );
  return user && pass ? { user, pass } : null;
}

export async function sendTeamUpdateEmail(
  auth: NonNullable<ReturnType<typeof getTeamUpdateMailConfig>>,
  recipients: string[],
  update: { title: string; message: string },
) {
  const transport = createTransport({
    host: "smtp.gmail.com",
    port: 587,
    secure: false,
    requireTLS: true,
    auth,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  const text = siteUrl
    ? `${update.message}\n\nView your team dashboard: ${new URL("/business-mandate/dashboard", siteUrl)}`
    : update.message;
  let accepted = 0;

  for (
    let index = 0;
    index < recipients.length;
    index += MAX_RECIPIENTS_PER_MESSAGE
  ) {
    const bcc = recipients.slice(index, index + MAX_RECIPIENTS_PER_MESSAGE);
    try {
      const delivery = await transport.sendMail({
        from: { name: "E-Cell, MIT Manipal", address: auth.user },
        bcc,
        subject: `[Business Mandate] ${update.title}`,
        text,
      });
      accepted += delivery.accepted.length;
    } catch (error) {
      // Log the SMTP status without logging credentials or recipient addresses.
      const smtpError = error as { code?: string; responseCode?: number };
      console.error("Business Mandate update SMTP failed", {
        code: smtpError.code,
        responseCode: smtpError.responseCode,
      });
      break;
    }
  }

  return accepted;
}

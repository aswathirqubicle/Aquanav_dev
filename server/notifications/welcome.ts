import { db } from "../db";
import { companies } from "@shared/schema";
import { sendMail, type SendMailResult } from "../lib/graph-mail";
import { renderWelcomeEmail } from "./templates";

/** What the Email Log keeps in place of the real temporary password. */
export const MASKED_PASSWORD = "••••••••••••••";

export interface WelcomeEmailInput {
  employee: {
    id: number;
    firstName: string;
    lastName: string;
    email: string | null;
  };
  username: string;
  temporaryPassword: string;
  appOrigin?: string | null;
}

/**
 * Email a new employee their login details. Called after the create response
 * has gone out; never throws, and sendMail records the attempt in the Email
 * Log — with the password masked, so it is not stored in plain text there.
 */
export async function sendWelcomeEmail(input: WelcomeEmailInput): Promise<void> {
  await sendWelcomeEmailWithResult(input);
}

/**
 * The same email, but it reports whether the message went out. For callers
 * that must act on the outcome: the one-off script that gives existing
 * employees a new temporary password puts the old password back when this
 * returns sent: false. Never throws. Email not configured (skipped) and no
 * address both come back as sent: false.
 */
export async function sendWelcomeEmailWithResult(
  input: WelcomeEmailInput,
): Promise<SendMailResult> {
  try {
    const to = input.employee.email?.trim();
    if (!to) return { sent: false, error: "No email address" };

    let companyName: string | null = null;
    try {
      const [company] = await db.select().from(companies).limit(1);
      companyName = company?.name ?? null;
    } catch {
      // The company name is a nicety; send without it.
    }

    const employeeName = `${input.employee.firstName} ${input.employee.lastName}`.trim();
    const common = {
      employeeName,
      companyName,
      loginUrl: input.appOrigin ?? null,
      username: input.username,
    };
    const { subject, html } = renderWelcomeEmail({
      ...common,
      temporaryPassword: input.temporaryPassword,
    });

    return await sendMail({
      to: [to],
      subject,
      html,
      logHtml: renderWelcomeEmail({ ...common, temporaryPassword: MASKED_PASSWORD }).html,
      recipientNames: { [to]: employeeName },
      template: "welcome",
      relatedType: "employee",
      relatedId: input.employee.id,
    });
  } catch (error: any) {
    console.error("[email] Welcome email failed:", error);
    return { sent: false, error: error?.message || "Unknown error" };
  }
}

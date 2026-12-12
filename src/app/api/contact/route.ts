import { NextResponse } from "next/server";
import { z } from "zod";
import { sendContactEmail } from "@/lib/mailer";
import { checkSharedRateLimit, rateLimitKey, PUBLIC_API_POLICY } from "@/lib/rate-limit";

const contactSchema = z.object({
  name: z.string({ error: "Name is required." }).trim().min(1, "Name is required.").max(100),
  email: z
    .string({ error: "Email is required." })
    .trim()
    .max(200)
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Please provide a valid email address."),
  subject: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((value) => value || undefined),
  message: z.string({ error: "Message is required." }).trim().min(1, "Message is required.").max(5000, "Message is too long (5000 characters max)."),
});

export async function POST(request: Request) {
  const limited = await checkSharedRateLimit(rateLimitKey(request, "contact"), PUBLIC_API_POLICY);
  if (!limited.allowed) {
    return NextResponse.json(
      { success: false, error: "Too many requests. Please try again later." },
      { status: 429, headers: { "Retry-After": String(Math.ceil((limited.resetAt - Date.now()) / 1000)) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "Invalid request." }, { status: 400 });
  }

  const parsed = contactSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0]?.message || "Name, email, and message are required." },
      { status: 400 }
    );
  }

  try {
    await sendContactEmail(parsed.data);
    return NextResponse.json({
      success: true,
      message: "Thank you! Your message has been sent successfully. We will get back to you shortly.",
    });
  } catch (error) {
    // Log the real cause; never send SMTP or server details to the visitor.
    console.error("Contact API error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to send email. Please try calling us directly or try again later." },
      { status: 500 }
    );
  }
}

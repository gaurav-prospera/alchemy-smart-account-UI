import { NextResponse } from "next/server";

/**
 * Support form API - creates Zendesk tickets from /zendesk-form submissions.
 * Requires: ZENDESK_SUBDOMAIN, ZENDESK_EMAIL, ZENDESK_API_TOKEN in env.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { name, email, message } = body;

    if (!name || !email || !message) {
      return NextResponse.json(
        { error: "Name, email, and message are required" },
        { status: 400 }
      );
    }

    const subdomain = process.env.ZENDESK_SUBDOMAIN;
    const zendeskEmail = process.env.ZENDESK_EMAIL;
    const apiToken = process.env.ZENDESK_API_TOKEN;

    if (!subdomain || !zendeskEmail || !apiToken) {
      console.error("[Support] Missing Zendesk env: subdomain, email, or token");
      return NextResponse.json(
        { error: "Support is not configured. Please contact the administrator." },
        { status: 503 }
      );
    }

    const url = `https://${subdomain}.zendesk.com/api/v2/tickets.json`;
    const auth = Buffer.from(`${zendeskEmail}/token:${apiToken}`).toString(
      "base64"
    );

    const zendeskRes = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Basic ${auth}`,
      },
      body: JSON.stringify({
        ticket: {
          subject: `Support request from ${name}`,
          comment: { body: message },
          requester: { name, email },
          tags: ["web-form", "prospera"],
        },
      }),
    });

    if (!zendeskRes.ok) {
      const errText = await zendeskRes.text();
      console.error("[Support] Zendesk API error:", zendeskRes.status, errText);
      return NextResponse.json(
        { error: "Failed to submit. Please try again or use the chat widget." },
        { status: 502 }
      );
    }

    const data = await zendeskRes.json();
    return NextResponse.json({ success: true, ticketId: data.ticket?.id });
  } catch (err) {
    console.error("[Support] Error:", err);
    return NextResponse.json(
      { error: "Failed to process request" },
      { status: 500 }
    );
  }
}

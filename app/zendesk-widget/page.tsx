"use client";

import Script from "next/script";
import Header from "../components/header";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

/**
 * Zendesk pre-built Web Widget page.
 * The widget loads as a floating chat bubble when NEXT_PUBLIC_ZENDESK_WIDGET_KEY is set.
 * Get your key from: Admin Center > Channels > Messaging > Installation tab
 */
export default function ZendeskWidgetPage() {
  const widgetKey = process.env.NEXT_PUBLIC_ZENDESK_WIDGET_KEY;

  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/30">
      <Header />
      <main className="container mx-auto px-4 py-12">
        <Card className="max-w-2xl mx-auto">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MessageCircle className="h-6 w-6" />
              Zendesk Support Widget
            </CardTitle>
            <CardDescription>
              Chat with our support team using the pre-built Zendesk widget. The
              floating chat bubble appears in the bottom-right corner when
              configured.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {widgetKey ? (
              <>
                <p className="text-sm text-muted-foreground">
                  The Zendesk chat widget should appear in the bottom-right
                  corner. Click it to start a conversation.
                </p>
                {/* Zendesk Messaging Web Widget - loads only on this page */}
                <Script
                  id="ze-snippet"
                  src={`https://static.zdassets.com/ekr/snippet.js?key=${widgetKey}`}
                  strategy="afterInteractive"
                />
              </>
            ) : (
              <div className="rounded-lg border border-dashed p-6 text-center space-y-4">
                <p className="text-sm text-muted-foreground">
                  Add your Zendesk widget key to enable the chat widget.
                </p>
                <ol className="text-left text-sm text-muted-foreground space-y-2 list-decimal list-inside">
                  <li>Go to Zendesk Admin Center</li>
                  <li>Channels → Messaging and social → Messaging</li>
                  <li>Click your widget → Installation tab → Copy the key</li>
                  <li>Add to .env.local: NEXT_PUBLIC_ZENDESK_WIDGET_KEY=your_key</li>
                  <li>Restart the dev server</li>
                </ol>
              </div>
            )}
            <Button variant="outline" asChild>
              <Link href="/zendesk-form">Or use the custom support form</Link>
            </Button>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

"use client";

import { useState } from "react";
import Header from "../components/header";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";

type FormState = "idle" | "loading" | "success" | "error";

/**
 * Custom support form - Zendesk-style UX with required fields,
 * error handling, and confirmation states.
 */
export default function ZendeskFormPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [captchaVerified, setCaptchaVerified] = useState(false);
  const [formState, setFormState] = useState<FormState>("idle");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});

    // Validation - required fields
    const newErrors: Record<string, string> = {};
    if (!name.trim()) newErrors.name = "Name is required";
    if (!email.trim()) newErrors.email = "Email is required";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      newErrors.email = "Please enter a valid email address";
    }
    if (!message.trim()) newErrors.message = "Message is required";
    if (!captchaVerified) newErrors.captcha = "Please verify you are not a robot";

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setFormState("loading");
    try {
      const res = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), email: email.trim(), message: message.trim() }),
      });

      if (!res.ok) throw new Error("Failed to submit");
      setFormState("success");
      setName("");
      setEmail("");
      setMessage("");
      setCaptchaVerified(false);
    } catch {
      setFormState("error");
      setErrors({ submit: "Something went wrong. Please try again." });
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/30">
      <Header />
      <main className="container mx-auto px-4 py-12">
        <Card className="max-w-xl mx-auto">
          <CardHeader>
            <CardTitle>Contact Support</CardTitle>
            <CardDescription>
              Send us a message and we&apos;ll get back to you as soon as possible.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {formState === "success" ? (
              <div className="text-center py-8 space-y-4">
                <CheckCircle2 className="h-16 w-16 text-green-500 mx-auto" />
                <h3 className="font-semibold text-lg">Message sent successfully</h3>
                <p className="text-sm text-muted-foreground">
                  We&apos;ve received your request and will respond shortly.
                </p>
                <Button onClick={() => setFormState("idle")} variant="outline">
                  Send another message
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-6">
                {formState === "error" && errors.submit && (
                  <div
                    className="flex items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                    role="alert"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {errors.submit}
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="name">
                    Name <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    aria-required
                    aria-invalid={!!errors.name}
                    aria-describedby={errors.name ? "name-error" : undefined}
                    className={cn(errors.name && "border-destructive")}
                    disabled={formState === "loading"}
                  />
                  {errors.name && (
                    <p id="name-error" className="text-sm text-destructive">
                      {errors.name}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="email">
                    Email <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    aria-required
                    aria-invalid={!!errors.email}
                    aria-describedby={errors.email ? "email-error" : undefined}
                    className={cn(errors.email && "border-destructive")}
                    disabled={formState === "loading"}
                  />
                  {errors.email && (
                    <p id="email-error" className="text-sm text-destructive">
                      {errors.email}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="message">
                    Message <span className="text-destructive">*</span>
                  </Label>
                  <Textarea
                    id="message"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="How can we help?"
                    rows={5}
                    aria-required
                    aria-invalid={!!errors.message}
                    aria-describedby={errors.message ? "message-error" : undefined}
                    className={cn(errors.message && "border-destructive")}
                    disabled={formState === "loading"}
                  />
                  {errors.message && (
                    <p id="message-error" className="text-sm text-destructive">
                      {errors.message}
                    </p>
                  )}
                </div>

                {/* CAPTCHA placeholder - replace with Cloudflare Turnstile or reCAPTCHA */}
                <div className="space-y-2">
                  <Label>
                    Verification <span className="text-destructive">*</span>
                  </Label>
                  <div
                    className={cn(
                      "flex items-center gap-2 rounded-md border p-4",
                      errors.captcha ? "border-destructive" : "border-input"
                    )}
                  >
                    <input
                      type="checkbox"
                      id="captcha"
                      checked={captchaVerified}
                      onChange={(e) => setCaptchaVerified(e.target.checked)}
                      disabled={formState === "loading"}
                      className="h-4 w-4 rounded border-input"
                      aria-describedby={errors.captcha ? "captcha-error" : undefined}
                    />
                    <label
                      htmlFor="captcha"
                      className="text-sm cursor-pointer select-none"
                    >
                      I&apos;m not a robot
                    </label>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    For production, replace this with Cloudflare Turnstile or
                    Google reCAPTCHA.
                  </p>
                  {errors.captcha && (
                    <p id="captcha-error" className="text-sm text-destructive">
                      {errors.captcha}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  disabled={formState === "loading"}
                >
                  {formState === "loading" ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Sending...
                    </>
                  ) : (
                    "Submit"
                  )}
                </Button>
              </form>
            )}

            <Button variant="link" className="mt-6 w-full" asChild>
              <Link href="/zendesk-widget">Or use the chat widget instead</Link>
            </Button>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

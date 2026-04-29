"use client";

import { useState } from "react";
import { Shield, KeyRound, Smartphone, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  useAddPasskey,
  useMFA,
  useSignerStatus,
} from "@account-kit/react";
import { QRCodeSVG } from "qrcode.react";

/**
 * Security & Recovery: prompts users to add passkey and/or MFA (TOTP)
 * so they can recover access if they lose social login.
 */
export default function SecurityRecoveryCard() {
  const [mfaStep, setMfaStep] = useState<"idle" | "qr" | "verify">("idle");
  const [qrUrl, setQrUrl] = useState("");
  const [factorId, setFactorId] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [mfaSuccess, setMfaSuccess] = useState(false);

  const { isConnected } = useSignerStatus();
  const { addPasskey, isAddingPasskey, error: passkeyError } = useAddPasskey();
  const {
    addMFA,
    verifyMFA,
    getMFAFactors,
    isReady: mfaReady,
  } = useMFA();

  const handleSetupAuthenticator = () => {
    addMFA.mutate(
      { multiFactorType: "totp" },
      {
        onSuccess: (result) => {
          setQrUrl(result.multiFactorTotpUrl);
          setFactorId(result.multiFactorId);
          setMfaStep("qr");
        },
        onError: () => setMfaStep("idle"),
      }
    );
  };

  const handleVerifyTotp = () => {
    verifyMFA.mutate(
      { multiFactorId: factorId, multiFactorCode: totpCode },
      {
        onSuccess: () => {
          setMfaSuccess(true);
          setMfaStep("idle");
          setQrUrl("");
          setFactorId("");
          setTotpCode("");
          getMFAFactors.mutate();
        },
        onError: () => {},
      }
    );
  };

  // Show card when connected; passkey works standalone, MFA section needs mfaReady
  if (!isConnected) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Shield className="h-5 w-5" />
          Security & Recovery
        </CardTitle>
        <CardDescription>
          Add backup authentication so you can recover your wallet if you lose
          access to your main login (e.g., Gmail). We recommend adding a passkey
          and/or an authenticator app. To test: sign out, then sign in with
          Passkey instead of Google.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Add Passkey */}
        <div className="space-y-2">
          <Label className="flex items-center gap-2">
            <KeyRound className="h-4 w-4" />
            Passkey (backup login)
          </Label>
          <p className="text-sm text-muted-foreground">
            Use face ID, fingerprint, or device PIN to sign in if you lose social
            login.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => addPasskey()}
            disabled={isAddingPasskey}
            className="gap-2"
          >
            {isAddingPasskey ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <KeyRound className="h-4 w-4" />
            )}
            Add passkey
          </Button>
          {passkeyError && (
            <p className="text-sm text-red-600">{passkeyError.message}</p>
          )}
        </div>

        {/* MFA (TOTP) - only show when MFA is ready */}
        {mfaReady && (
        <div className="space-y-2">
          <Label className="flex items-center gap-2">
            <Smartphone className="h-4 w-4" />
            Authenticator app (MFA)
          </Label>
          <p className="text-sm text-muted-foreground">
            Use Google Authenticator, Authy, or 1Password for a second factor.
          </p>

          {mfaStep === "idle" && !mfaSuccess && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleSetupAuthenticator}
              disabled={addMFA.isPending}
              className="gap-2"
            >
              {addMFA.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Smartphone className="h-4 w-4" />
              )}
              Set up authenticator app
            </Button>
          )}

          {mfaStep === "qr" && qrUrl && (
            <div className="space-y-3 rounded-md border p-4">
              <p className="text-sm font-medium">
                Scan this QR code with your authenticator app
              </p>
              <div className="flex justify-center">
                <QRCodeSVG value={qrUrl} size={180} />
              </div>
              <p className="text-xs text-muted-foreground">
                Then enter the 6-digit code below
              </p>
              <div className="flex gap-2">
                <Input
                  placeholder="000000"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
                  className="font-mono"
                />
                <Button
                  size="sm"
                  onClick={handleVerifyTotp}
                  disabled={totpCode.length !== 6 || verifyMFA.isPending}
                >
                  {verifyMFA.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    "Verify"
                  )}
                </Button>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setMfaStep("idle");
                  setQrUrl("");
                  setFactorId("");
                }}
              >
                Cancel
              </Button>
              {verifyMFA.isError && (
                <p className="text-sm text-red-600">
                  Invalid code. Please try again.
                </p>
              )}
            </div>
          )}

          {mfaSuccess && (
            <p className="text-sm text-green-600 font-medium">
              Authenticator app configured successfully.
            </p>
          )}

          {addMFA.isError && mfaStep === "idle" && (
            <p className="text-sm text-red-600">{addMFA.error?.message}</p>
          )}
        </div>
        )}
      </CardContent>
    </Card>
  );
}

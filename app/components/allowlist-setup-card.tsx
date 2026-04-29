"use client";

import { useState, useCallback } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  useSmartAccountClient,
  useGrantPermissions,
} from "@account-kit/react";
import { LocalAccountSigner } from "@aa-sdk/core";
import { generatePrivateKey } from "viem/accounts";
import { useNftContractAddress } from "@/app/hooks/useNftContractAddress";
import { NIKA_SELECTORS } from "@/lib/allowlist-config";

const NIKA_CONTRACT_ADDRESS = "0xfF971A0e566b2175D48393cbC082577F8629b39f" as const;

const SESSION_CONTEXT_KEY = "alchemy_mav2_allowlist_context";

/**
 * One-time setup: create a session key and grant allowlist permissions.
 * AllowlistModule is installed as part of this flow (Alchemy wallet API).
 * Session context is stored so it can be used with prepareCalls + sendPreparedCalls later.
 */
export default function AllowlistSetupCard() {
  const [sessionKeyAddress, setSessionKeyAddress] = useState<string | null>(
    null
  );
  const [savedContext, setSavedContext] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return sessionStorage.getItem(SESSION_CONTEXT_KEY);
  });

  const { client } = useSmartAccountClient({ type: "ModularAccountV2" });
  const nftContractAddress = useNftContractAddress();
  const {
    grantPermissionsAsync,
    isGrantingPermissions,
    error: grantError,
  } = useGrantPermissions({ client });

  const handleEnableAllowlist = useCallback(async () => {
    if (!client?.account?.address || !nftContractAddress) return;

    // Create a new session key (in production, consider secure storage)
    const privateKey = generatePrivateKey();
    const sessionKey = LocalAccountSigner.privateKeyToAccountSigner(privateKey);
    const sessionKeyAddr = await sessionKey.getAddress();
    setSessionKeyAddress(sessionKeyAddr);

    const expirySec = Math.floor(Date.now() / 1000) + 86400; // 24h

    const permissions = [
      // Allowed: NFT mint contract (all functions)
      {
        type: "contract-access" as const,
        data: { address: nftContractAddress },
      },
      // Allowed: Nika contract – only store(uint256) and retrieve()
      {
        type: "functions-on-contract" as const,
        data: {
          address: NIKA_CONTRACT_ADDRESS,
          functions: [NIKA_SELECTORS.store, NIKA_SELECTORS.retrieve],
        },
      },
    ];

    try {
      const result = await grantPermissionsAsync({
        key: {
          publicKey: sessionKeyAddr,
          type: "secp256k1",
        },
        expirySec,
        permissions,
      });

      if (result?.context) {
        setSavedContext(result.context);
        sessionStorage.setItem(SESSION_CONTEXT_KEY, result.context);
      }
    } catch (e) {
      console.error("Grant permissions error:", e);
    }
  }, [
    client?.account?.address,
    nftContractAddress,
    grantPermissionsAsync,
  ]);

  const isAllowed = !!savedContext || !!sessionKeyAddress;
  const isDisabled =
    !client || !nftContractAddress || isGrantingPermissions;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5" />
          MAv2 Allowlist (Session Key)
        </CardTitle>
        <CardDescription>
          Enable a session key with allowlist permissions. Only the NFT contract
          and Nika store/retrieve are allowed. Gas is sponsored via your policy.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {savedContext && (
          <p className="text-sm text-green-600 font-medium">
            Allowlist enabled. Session context saved for this browser session.
          </p>
        )}
        {sessionKeyAddress && !savedContext && (
          <p className="text-sm text-muted-foreground">
            Session key: {sessionKeyAddress.slice(0, 10)}…
          </p>
        )}
        {grantError && (
          <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">
            {grantError.message}
          </div>
        )}
        <Button
          type="button"
          variant={isAllowed ? "outline" : "default"}
          onClick={handleEnableAllowlist}
          disabled={isDisabled || !!savedContext}
          className="gap-2"
        >
          {isGrantingPermissions ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Granting…
            </>
          ) : savedContext ? (
            "Allowlist already enabled"
          ) : (
            "Enable allowlist (grant session permissions)"
          )}
        </Button>
      </CardContent>
    </Card>
  );
}

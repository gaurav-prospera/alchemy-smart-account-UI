import { useState } from "react";
import { ExternalLink, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatAddress } from "@/lib/utils";
import { useUser, useSmartAccountClient } from "@account-kit/react";

export default function UserInfo() {
  const [isCopied, setIsCopied] = useState(false);
  const user = useUser();
  const userEmail = user?.email ?? "anon";
  const { client, address } = useSmartAccountClient({});

  // For external wallets, client is undefined but address is set
  // For embedded wallets, use client?.account?.address
  const walletAddress = address || client?.account?.address;

  // Must match server-side logic in lib/bcb-store.ts:getOrCreateClientReferenceForWallet
  const clientReferenceId =
    walletAddress && typeof walletAddress === "string"
      ? (() => {
          const key = walletAddress.trim().toLowerCase();
          if (!key) return "";
          const base = key.replace(/^0x/, "");
          const prefix = base.slice(0, 8);
          const suffix = base.slice(-8);
          const candidate = `${prefix}-${suffix || prefix}`;
          return candidate.slice(0, 32);
        })()
      : "";

  const handleCopy = () => {
    navigator.clipboard.writeText(walletAddress ?? "");
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>User Profile</CardTitle>
        <CardDescription>
          Your users are always in control of their non-custodial smart wallet.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <p className="text-sm font-medium text-muted-foreground mb-1">
            Email
          </p>
          <p className="font-medium">{userEmail}</p>
        </div>
        <div>
          <div className="flex items-center gap-2 mb-1">
            <p className="text-sm font-medium text-muted-foreground">
              Smart wallet address
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="font-mono text-xs py-1 px-2">
              {formatAddress(walletAddress ?? "")}
            </Badge>
            <TooltipProvider>
              <Tooltip open={isCopied}>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    onClick={handleCopy}
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  <p>Copied!</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              onClick={() => {
                if (walletAddress && client?.chain?.blockExplorers?.default?.url) {
                  window.open(
                    `${client.chain.blockExplorers.default.url}/address/${walletAddress}`,
                    "_blank"
                  );
                }
              }}
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
        {clientReferenceId && (
          <div>
            <p className="text-sm font-medium text-muted-foreground mb-1">
              BCB client reference ID
            </p>
            <p className="font-mono text-xs break-all">{clientReferenceId}</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

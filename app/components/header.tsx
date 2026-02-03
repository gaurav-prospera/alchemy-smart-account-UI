import { Button } from "@/components/ui/button";
import { LogOut, MessageCircle, FileText } from "lucide-react";
import { useLogout, useSignerStatus, useSmartAccountClient } from "@account-kit/react";
import Image from "next/image";
import Link from "next/link";

export default function Header() {
  const { logout } = useLogout();
  const { isConnected: isSignerConnected } = useSignerStatus();
  const { address } = useSmartAccountClient({});
  
  // Check if connected via signer status OR if address exists (for external wallets)
  // For external wallets, client is undefined but address is set
  const isConnected = isSignerConnected || !!address;

  return (
    <header className="border-b">
      <div className="container mx-auto px-4 py-4 flex justify-between items-center">
        <div className="flex items-center gap-6">
          <Link href="/">
            <Image
              src="/smart-wallets.svg"
              alt="Smart Wallets"
              width={200}
              height={26}
              className="h-6 w-auto"
            />
          </Link>
          <nav className="flex items-center gap-2" aria-label="Support">
            <Button variant="ghost" size="sm" asChild>
              <Link href="/zendesk-widget" className="gap-2">
                <MessageCircle className="h-4 w-4" />
                <span className="hidden sm:inline">Widget</span>
              </Link>
            </Button>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/zendesk-form" className="gap-2">
                <FileText className="h-4 w-4" />
                <span className="hidden sm:inline">Support Form</span>
              </Link>
            </Button>
          </nav>
        </div>

        {isConnected && (
          <Button
            variant="ghost"
            size="sm"
            className="gap-2"
            onClick={() => logout()}
          >
            <LogOut className="h-4 w-4" />
            <span>Logout</span>
          </Button>
        )}
      </div>
    </header>
  );
}

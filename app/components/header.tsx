"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { LogOut, MessageCircle, FileText, CreditCard } from "lucide-react";
import { useLogout, useSignerStatus } from "@account-kit/react";
import Image from "next/image";
import Link from "next/link";

export default function Header() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const { logout, isLoggingOut } = useLogout({
    onSuccess: () => router.refresh(),
  });
  const { isConnected: signerConnected } = useSignerStatus();
  const isConnected = signerConnected;

  useEffect(() => {
    setMounted(true);
  }, []);

  const handleLogout = () => {
    logout();
  };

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
                <span>Widget</span>
              </Link>
            </Button>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/zendesk-form" className="gap-2">
                <FileText className="h-4 w-4" />
                <span>Support Form</span>
              </Link>
            </Button>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/bcb" className="gap-2">
                <CreditCard className="h-4 w-4" />
                <span>BCB Dashboard</span>
              </Link>
            </Button>
          </nav>
        </div>

        {/* Render logout only after mount so server and client initial HTML match (avoids hydration error) */}
        {mounted && isConnected && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-2"
            onClick={handleLogout}
            disabled={isLoggingOut}
            aria-label="Log out"
          >
            <LogOut className="h-4 w-4" />
            <span>Logout</span>
          </Button>
        )}
      </div>
    </header>
  );
}

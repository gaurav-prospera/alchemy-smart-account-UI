"use client";

import { useEffect } from "react";
import {
  useSmartAccountClient,
  useSignerStatus,
  useAuthModal,
} from "@account-kit/react";
import UserInfoCard from "./components/user-info-card";
import NftMintCard from "./components/nft-mint-card";
import NikaTestingContract from "./components/nika-testing-contract";
import LoginCard from "./components/login-card";
import Header from "./components/header";
import LearnMore from "./components/learn-more";
import AllowlistSetupCard from "./components/allowlist-setup-card";
import SecurityRecoveryCard from "./components/security-recovery-card";

/**
 * Dashboard that uses useSmartAccountClient. Only mounted when connected
 * so we never call it when store.chain is undefined (e.g. after logout).
 */
function ConnectedDashboard() {
  const { address } = useSmartAccountClient({
    type: "ModularAccountV2",
  });
  const signerStatus = useSignerStatus();
  const isConnected = signerStatus.isConnected || !!address;

  if (!isConnected) return null;

  return (
    <div className="grid gap-8 md:grid-cols-[1fr_2fr]">
      <div className="flex flex-col gap-8">
        <UserInfoCard />
        <SecurityRecoveryCard />
        <AllowlistSetupCard />
        <LearnMore />
      </div>
      <div className="flex flex-col gap-8">
        <NftMintCard />
        <NikaTestingContract />
      </div>
    </div>
  );
}

export default function Home() {
  const signerStatus = useSignerStatus();
  const { closeAuthModal, isOpen: isAuthModalOpen } = useAuthModal();
  const isConnected = signerStatus.isConnected;

  // Close auth modal when user becomes connected (e.g. after WalletConnect/MetaMask approval).
  // Social login closes the modal itself; external wallet flow does not.
  useEffect(() => {
    if (isConnected && isAuthModalOpen) {
      closeAuthModal();
    }
  }, [isConnected, isAuthModalOpen, closeAuthModal]);

  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/30">
      <Header />
      <div className="bg-bg-main bg-cover bg-center bg-no-repeat h-[calc(100vh-4rem)]">
        <main className="container mx-auto px-4 py-8 h-full">
          {isConnected ? (
            <ConnectedDashboard />
          ) : (
            <div className="flex justify-center items-center h-full pb-[4rem]">
              <LoginCard />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

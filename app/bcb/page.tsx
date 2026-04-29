"use client";

import { useState, useEffect, useCallback } from "react";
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
import {
  CreditCard,
  ArrowDownToLine,
  ArrowUpFromLine,
  Loader2,
  AlertCircle,
  ExternalLink,
  Copy,
  Wallet,
  Banknote,
  RefreshCw,
  Info,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useSmartAccountClient, useSignerStatus } from "@account-kit/react";
import Link from "next/link";

type TabId = "accounts" | "receive" | "send" | "fx" | "withdraw-info";

type StoredAccount = {
  virtualAccountNumber: string;
  bicCode: string;
  currency: string;
  accountHolderName?: string;
  accountName?: string;
  balance?: { currency: string; amount: string };
};

// Currencies we expose in dropdowns for VA create + transfers; any ISO 4217 works for BCB if you use overrides.
const CURRENCIES = ["USD", "EUR", "GBP", "BMD"];

type BalanceItem = {
  accountNumber: string;
  balance?: { currency: string; amount: string };
};

/** Format balance in the VA's currency (e.g. USD → $1,234.56, GBP → £1,234.56). */
const formatBalance = (currency: string, amount: string): string => {
  const num = parseFloat(amount);
  if (Number.isNaN(num)) return "—";
  const symbol = currency === "USD" ? "$" : currency === "GBP" ? "£" : currency === "EUR" ? "€" : currency + " ";
  return `${symbol}${num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/**
 * Full BCB dashboard: virtual accounts (create single/multi-currency), receive, send, FX, withdraw info.
 * Scoped to connected wallet (Alchemy social or direct wallet).
 */
export default function BcbDashboardPage() {
  const { address } = useSmartAccountClient({ type: "ModularAccountV2" });
  const signerStatus = useSignerStatus();
  const walletAddress = address ?? "";

  const [activeTab, setActiveTab] = useState<TabId>("accounts");
  const [accounts, setAccounts] = useState<StoredAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(false);

  // Create: single
  const [createCurrency, setCreateCurrency] = useState("USD");
  const [createName, setCreateName] = useState("");
  const [createStatus, setCreateStatus] = useState<"idle" | "loading" | "ok" | "err">("idle");
  const [createJob, setCreateJob] = useState<{ jobId: string; resultUrl: string } | null>(null);
  const [createError, setCreateError] = useState("");

  // Create: multi-currency (batch)
  const [multiCurrencies, setMultiCurrencies] = useState<string[]>(["USD", "EUR"]);
  const [multiName, setMultiName] = useState("");
  const [multiStatus, setMultiStatus] = useState<"idle" | "loading" | "ok" | "err">("idle");
  const [multiJob, setMultiJob] = useState<{ jobId: string } | null>(null);
  const [multiError, setMultiError] = useState("");

  // Receive: selected account, deposits
  const [depositAccount, setDepositAccount] = useState("");
  const [depositData, setDepositData] = useState<unknown>(null);
  const [depositStatus, setDepositStatus] = useState<"idle" | "loading" | "ok" | "err">("idle");
  const [depositError, setDepositError] = useState("");

  // Balances
  const [balancesData, setBalancesData] = useState<{ data?: BalanceItem[] } | null>(null);
  const [balancesLoading, setBalancesLoading] = useState(false);

  // Transactions
  const [txAccount, setTxAccount] = useState("");
  const [txData, setTxData] = useState<unknown>(null);
  const [txStatus, setTxStatus] = useState<"idle" | "loading" | "ok" | "err">("idle");
  const [txError, setTxError] = useState("");

  // Send SWIFT
  const [sendForm, setSendForm] = useState({
    debtorAccount: "",
    currency: "USD",
    amount: "",
    creditorIban: "",
    creditorName: "",
    creditorBic: "",
  });
  const [sendStatus, setSendStatus] = useState<"idle" | "loading" | "ok" | "err">("idle");
  const [sendError, setSendError] = useState("");
  const [sendMode, setSendMode] = useState<"swift" | "internal_va" | "internal_bcb">("swift");
  const [lastSwiftPaymentId, setLastSwiftPaymentId] = useState<string | null>(null);
  const [lastSwiftIdempotencyKey, setLastSwiftIdempotencyKey] = useState<string | null>(null);
  const [swiftStatusData, setSwiftStatusData] = useState<unknown>(null);
  const [swiftStatusLoading, setSwiftStatusLoading] = useState(false);
  const [swiftStatusError, setSwiftStatusError] = useState("");
  const [crossCurrencySwiftModal, setCrossCurrencySwiftModal] = useState<{
    sourceAccount: string;
    sourceCurrency: string;
    destinationAccount: string;
    destinationCurrency: string;
    destinationBic?: string;
    destinationAccountName?: string;
    destinationHolderName?: string;
  } | null>(null);

  // Internal VA -> VA: 2-step via BCB parent account (not settlement — see BCB UAT guidance)
  const [internalForm, setInternalForm] = useState({
    sourceVa: "",
    destinationVa: "",
    parentAccount: "",
    currency: "USD",
    amount: "",
  });
  const [internalResult, setInternalResult] = useState<{ step1?: unknown; step2?: unknown } | null>(null);

  // Internal transfer via BCB POST /v1/internal-transfers (same or cross-currency when enabled)
  const [internalBcbForm, setInternalBcbForm] = useState({
    debitAccountNumber: "",
    debitAmountCurrency: "USD",
    debitCurrencyOverride: "",
    creditAccountNumber: "",
    creditAmountCurrency: "EUR",
    creditCurrencyOverride: "",
    amount: "",
    endToEndIdentification: "",
    remittanceInformation: "",
  });
  const [internalBcbResult, setInternalBcbResult] = useState<unknown>(null);

  // UAT: simulate SWIFT deposit (fund VA in sandbox)
  const [simulateForm, setSimulateForm] = useState({
    creditAccountNumber: "",
    currency: "USD",
    amount: "100.00",
    externalAccountNumber: "GB29NWBK60161331926819",
    orderingBank: "DEUTDEFF",
    orderingCustomerText: "Global Trading Corp\n100 Finance Street",
    remittanceText: "UAT simulated deposit",
  });
  const [simulateStatus, setSimulateStatus] = useState<"idle" | "loading" | "ok" | "err">("idle");
  const [simulateError, setSimulateError] = useState("");
  const [simulateResult, setSimulateResult] = useState<unknown>(null);

  // FX
  const [fxFrom, setFxFrom] = useState("USD");
  const [fxTo, setFxTo] = useState("EUR");
  const [fxAmount, setFxAmount] = useState("100");
  const [fxQuote, setFxQuote] = useState<{
    sourceCurrency?: { currency: string; amount: string };
    targetCurrency?: { currency: string; amount: string };
    exchangeRate?: number;
    expiryDateTime?: string | null;
  } | null>(null);
  const [fxStatus, setFxStatus] = useState<"idle" | "loading" | "ok" | "err">("idle");
  const [fxError, setFxError] = useState("");

  // Deposits webhook subscription
  const [depositsWebhookUrl, setDepositsWebhookUrl] = useState("");
  const [depositsWebhookStatus, setDepositsWebhookStatus] = useState<"idle" | "loading" | "ok" | "err">("idle");
  const [depositsWebhookError, setDepositsWebhookError] = useState("");
  const [depositsSubscriptionId, setDepositsSubscriptionId] = useState<string | null>(null);

  // Session JWT for BCB API (identifier from token, not wallet in URL/body)
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  useEffect(() => {
    if (!walletAddress) {
      setSessionToken(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ walletAddress }),
        });
        const data = await res.json();
        if (!cancelled && res.ok && data.token) setSessionToken(data.token);
        else if (!cancelled) setSessionToken(null);
      } catch {
        if (!cancelled) setSessionToken(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [walletAddress]);

  const getAuthHeaders = useCallback((): Record<string, string> => {
    if (!sessionToken) return {};
    return { Authorization: `Bearer ${sessionToken}` };
  }, [sessionToken]);

  const fetchAccounts = useCallback(async () => {
    if (!walletAddress || !sessionToken) return;
    setAccountsLoading(true);
    try {
      const res = await fetch("/api/bcb/virtual-accounts", {
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      const list = data.accounts ?? [];
      setAccounts(list);

      // Fetch balances via Get Virtual Account Balance so each VA shows balance in its currency
      if (list.length > 0) {
        const balanceRes = await fetch("/api/bcb/balances", {
          method: "POST",
          headers: { ...getAuthHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify({ accountNumbers: list.map((a: StoredAccount) => a.virtualAccountNumber) }),
        });
        const balanceJson = await balanceRes.json();
        const balanceList = balanceJson?.data ?? [];
        setAccounts((prev) =>
          prev.map((a) => {
            const item = balanceList.find((b: BalanceItem) => b.accountNumber === a.virtualAccountNumber);
            return item?.balance ? { ...a, balance: item.balance } : a;
          })
        );
      }
    } catch {
      setAccounts([]);
    } finally {
      setAccountsLoading(false);
    }
  }, [walletAddress, sessionToken, getAuthHeaders]);

  useEffect(() => {
    if (walletAddress && sessionToken) fetchAccounts();
  }, [walletAddress, sessionToken, fetchAccounts]);

  const pollJobResult = async (
    jobId: string,
    resultUrl?: string,
    walletAddr?: string
  ) => {
    const params = new URLSearchParams();
    if (resultUrl) params.set("resultUrl", resultUrl);
    if (walletAddr) params.set("walletAddress", walletAddr);
    const qs = params.toString();
    const url = `/api/bcb/jobs/${encodeURIComponent(jobId)}/result${qs ? `?${qs}` : ""}`;
    const res = await fetch(url, { headers: getAuthHeaders() });
    const data = await res.json();
    if (res.ok && data.accounts?.length) {
      setAccounts((prev) => {
        const byNum = new Map(prev.map((a) => [a.virtualAccountNumber, a]));
        for (const a of data.accounts) byNum.set(a.virtualAccountNumber, a);
        return Array.from(byNum.values());
      });
    }
    return data;
  };

  const handleCreateSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletAddress || !sessionToken) return;
    setCreateStatus("loading");
    setCreateError("");
    setCreateJob(null);
    try {
      const res = await fetch("/api/bcb/virtual-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          items: [{ currency: createCurrency, accountHolderName: createName.trim(), accountName: createName.trim() }],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setCreateStatus("ok");
      setCreateJob({ jobId: data.jobId, resultUrl: data.resultUrl });
      // Poll once after short delay; pass resultUrl+wallet so it works after server restart
      setTimeout(
        () =>
          pollJobResult(data.jobId, data.resultUrl, walletAddress),
        2000
      );
    } catch (err) {
      setCreateStatus("err");
      setCreateError(err instanceof Error ? err.message : "Unknown error");
    }
  };

  const handleCreateMulti = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletAddress || !sessionToken || !multiName.trim()) return;
    setMultiStatus("loading");
    setMultiError("");
    setMultiJob(null);
    try {
      const items = multiCurrencies.map((c) => ({
        currency: c,
        accountHolderName: multiName.trim(),
        accountName: `${multiName.trim()} - ${c}`,
      }));
      const res = await fetch("/api/bcb/virtual-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({ items }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMultiStatus("ok");
      setMultiJob({ jobId: data.jobId });
      setTimeout(
        () =>
          pollJobResult(data.jobId, data.resultUrl, walletAddress),
        2000
      );
    } catch (err) {
      setMultiStatus("err");
      setMultiError(err instanceof Error ? err.message : "Unknown error");
    }
  };

  const handleSubscribeDepositsWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletAddress || !sessionToken) return;

    setDepositsWebhookStatus("loading");
    setDepositsWebhookError("");
    setDepositsSubscriptionId(null);

    try {
      const callbackUrl = depositsWebhookUrl.trim();
      if (!callbackUrl) throw new Error("Please enter a callback URL (e.g. your webhook.site URL).");

      const res = await fetch("/api/bcb/webhooks/deposits/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({ callbackUrl }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to subscribe webhook.");

      setDepositsWebhookStatus("ok");
      setDepositsSubscriptionId(data.subscriptionId || null);
    } catch (err) {
      setDepositsWebhookStatus("err");
      setDepositsWebhookError(err instanceof Error ? err.message : "Unknown error");
    }
  };

  const handleFetchDeposits = async (e: React.FormEvent) => {
    e.preventDefault();
    setDepositStatus("loading");
    setDepositError("");
    setDepositData(null);
    try {
      const to = new Date();
      const from = new Date(to);
      from.setDate(from.getDate() - 30);
      const fromDate = from.toISOString().slice(0, 10);
      const toDate = to.toISOString().slice(0, 10);
      const q = new URLSearchParams({ fromDate, toDate });
      const res = await fetch(
        `/api/bcb/virtual-accounts/${encodeURIComponent(depositAccount)}/deposits?${q.toString()}`,
        { headers: getAuthHeaders() }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setDepositStatus("ok");
      setDepositData(data);
    } catch (err) {
      setDepositStatus("err");
      setDepositError(err instanceof Error ? err.message : "Unknown error");
    }
  };

  const handleFetchBalances = async () => {
    if (!walletAddress) return;
    setBalancesLoading(true);
    try {
      const res = await fetch("/api/bcb/balances", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({ walletAddress }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setBalancesData(data);
    } catch {
      setBalancesData(null);
    } finally {
      setBalancesLoading(false);
    }
  };

  const handleFetchTx = async (e: React.FormEvent) => {
    e.preventDefault();
    setTxStatus("loading");
    setTxError("");
    setTxData(null);
    try {
      const to = new Date();
      const from = new Date(to);
      from.setDate(from.getDate() - 30);
      const fromDate = from.toISOString().slice(0, 10);
      const toDate = to.toISOString().slice(0, 10);
      const q = new URLSearchParams({ fromDate, toDate });
      const res = await fetch(
        `/api/bcb/virtual-accounts/${encodeURIComponent(txAccount)}/transactions?${q.toString()}`,
        { headers: getAuthHeaders() }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setTxStatus("ok");
      setTxData(data);
    } catch (err) {
      setTxStatus("err");
      setTxError(err instanceof Error ? err.message : "Unknown error");
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletAddress || !sessionToken) return;

    setSendStatus("loading");
    setSendError("");
    setInternalResult(null);
    setInternalBcbResult(null);

    try {
      const readApiPayload = async (res: Response): Promise<Record<string, unknown>> => {
        const text = await res.text();
        if (!text) return {};
        try {
          return JSON.parse(text) as Record<string, unknown>;
        } catch {
          return { raw: text };
        }
      };

      if (sendMode === "swift") {
        const idempotencyKey = crypto.randomUUID();
        setLastSwiftIdempotencyKey(idempotencyKey);
        setLastSwiftPaymentId(null);
        setSwiftStatusData(null);
        setSwiftStatusError("");

        const res = await fetch("/api/bcb/payments/swift", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...getAuthHeaders() },
          body: JSON.stringify({
            ...sendForm,
            idempotencyKey,
          }),
        });
        const data = await readApiPayload(res);
        if (!res.ok) {
          throw new Error(
            (typeof data.error === "string" && data.error) ||
            (typeof data.raw === "string" && data.raw) ||
            "Failed"
          );
        }
        const paymentId =
          typeof data.id === "string"
            ? data.id
            : typeof data.paymentId === "string"
              ? data.paymentId
              : null;
        setLastSwiftPaymentId(paymentId);
        setSendStatus("ok");
        return;
      }

      if (sendMode === "internal_bcb") {
        const debitAccountNumber = internalBcbForm.debitAccountNumber.trim();
        const creditAccountNumber = internalBcbForm.creditAccountNumber.trim();
        const ovDr = internalBcbForm.debitCurrencyOverride.trim().toUpperCase();
        const ovCr = internalBcbForm.creditCurrencyOverride.trim().toUpperCase();
        const debitAmountCurrency =
          ovDr.length === 3 ? ovDr : internalBcbForm.debitAmountCurrency.trim().toUpperCase();
        const creditAmountCurrency =
          ovCr.length === 3 ? ovCr : internalBcbForm.creditAmountCurrency.trim().toUpperCase();
        const amount = internalBcbForm.amount.trim();
        if (!debitAccountNumber || !creditAccountNumber || !amount) {
          throw new Error("Debit account, credit account, and amount are required.");
        }
        if (debitAmountCurrency.length !== 3 || creditAmountCurrency.length !== 3) {
          throw new Error("Debit and credit currencies must be 3-letter ISO codes (dropdown or override).");
        }
        if (debitAmountCurrency !== creditAmountCurrency) {
          const destinationVa = accounts.find(
            (a) => a.virtualAccountNumber.trim() === creditAccountNumber
          );
          setCrossCurrencySwiftModal({
            sourceAccount: debitAccountNumber,
            sourceCurrency: debitAmountCurrency,
            destinationAccount: creditAccountNumber,
            destinationCurrency: creditAmountCurrency,
            destinationBic: destinationVa?.bicCode,
            destinationAccountName: destinationVa?.accountName,
            destinationHolderName: destinationVa?.accountHolderName,
          });
          setSendStatus("idle");
          setSendError("");
          return;
        }
        const idempotencyKey = crypto.randomUUID();
        const res = await fetch("/api/bcb/internal-transfers", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...getAuthHeaders(),
            "Idempotency-Key": idempotencyKey,
          },
          body: JSON.stringify({
            debitAccountNumber,
            debitAmountCurrency,
            creditAccountNumber,
            creditAmountCurrency,
            debitAmount: amount,
            endToEndIdentification: internalBcbForm.endToEndIdentification.trim() || undefined,
            remittanceInformation: internalBcbForm.remittanceInformation.trim() || undefined,
          }),
        });
        const data = await readApiPayload(res);
        if (!res.ok) {
          throw new Error(
            (typeof data.error === "string" && data.error) ||
              (typeof data.raw === "string" && data.raw) ||
              "Internal transfer failed"
          );
        }
        setInternalBcbResult(data);
        setSendStatus("ok");
        return;
      }

      const sourceVa = internalForm.sourceVa.trim();
      const destinationVa = internalForm.destinationVa.trim();
      const parentAccount = internalForm.parentAccount.trim();
      const currency = internalForm.currency.trim().toUpperCase();
      const amount = internalForm.amount.trim();

      if (!sourceVa || !destinationVa || !parentAccount || !currency || !amount) {
        throw new Error("All fields are required for internal VA transfer.");
      }
      if (sourceVa === destinationVa) {
        throw new Error("Source VA and destination VA must be different.");
      }

      const debitRes = await fetch(
        `/api/bcb/virtual-accounts/${encodeURIComponent(sourceVa)}/transfers/debit`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", ...getAuthHeaders() },
          body: JSON.stringify({
            debitAmount: amount,
            debitAmountCurrency: currency,
            creditAccountNumber: parentAccount,
            creditAmountCurrency: currency,
            idempotencyKey: crypto.randomUUID(),
          }),
        }
      );
      const debitData = await readApiPayload(debitRes);
      if (!debitRes.ok) {
        throw new Error(
          `Step 1 failed: ${
            (typeof debitData.error === "string" && debitData.error) ||
            (typeof debitData.raw === "string" && debitData.raw) ||
            "debit transfer failed"
          }`
        );
      }

      // Step 2: Settlement -> VA B (credit destination VA)
      const creditRes = await fetch(
        `/api/bcb/virtual-accounts/${encodeURIComponent(destinationVa)}/transfers/credit`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", ...getAuthHeaders() },
          body: JSON.stringify({
            debitAccountNumber: parentAccount,
            debitAmountCurrency: currency,
            creditAmountCurrency: currency,
            debitAmount: amount,
            idempotencyKey: crypto.randomUUID(),
          }),
        }
      );
      const creditData = await readApiPayload(creditRes);
      if (!creditRes.ok) {
        throw new Error(
          `Step 2 failed: ${
            (typeof creditData.error === "string" && creditData.error) ||
            (typeof creditData.raw === "string" && creditData.raw) ||
            "credit transfer failed"
          }`
        );
      }

      setInternalResult({ step1: debitData, step2: creditData });
      setSendStatus("ok");
    } catch (err) {
      setSendStatus("err");
      setSendError(err instanceof Error ? err.message : "Unknown error");
    }
  };

  const handleSimulateDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletAddress || !sessionToken) return;
    setSimulateStatus("loading");
    setSimulateError("");
    setSimulateResult(null);
    try {
      const orderingCustomer = simulateForm.orderingCustomerText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 4);
      const remittanceInformation = simulateForm.remittanceText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 4);
      const res = await fetch("/api/bcb/testing/deposit-simulation", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          creditAccountNumber: simulateForm.creditAccountNumber.trim(),
          instructedAmount: {
            currency: simulateForm.currency.trim().toUpperCase(),
            amount: simulateForm.amount.trim(),
          },
          externalAccountNumber: simulateForm.externalAccountNumber.trim(),
          orderingBank: simulateForm.orderingBank.trim(),
          orderingCustomer,
          remittanceInformation:
            remittanceInformation.length > 0 ? remittanceInformation : ["UAT deposit"],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((data as { error?: string }).error || "Deposit simulation failed");
      }
      setSimulateResult(data);
      setSimulateStatus("ok");
      await fetchAccounts();
    } catch (err) {
      setSimulateStatus("err");
      setSimulateError(err instanceof Error ? err.message : "Unknown error");
    }
  };

  const handleCheckSwiftStatus = async () => {
    if (!lastSwiftPaymentId || !sessionToken) return;
    setSwiftStatusLoading(true);
    setSwiftStatusError("");
    setSwiftStatusData(null);
    try {
      const res = await fetch(
        `/api/bcb/payments/${encodeURIComponent(lastSwiftPaymentId)}/status`,
        { headers: getAuthHeaders() }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data as { error?: string }).error || "Failed to fetch payment status");
      setSwiftStatusData(data);
    } catch (err) {
      setSwiftStatusError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSwiftStatusLoading(false);
    }
  };

  const handleFxQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    setFxStatus("loading");
    setFxError("");
    setFxQuote(null);
    try {
      const q = new URLSearchParams({
        unitCurrency: fxFrom,
        currencyOfTransfer: fxTo,
        instructedAmount: fxAmount,
      });
      const res = await fetch(`/api/bcb/fx-quotes?${q.toString()}`, {
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setFxStatus("ok");
      setFxQuote(data);
    } catch (err) {
      setFxStatus("err");
      setFxError(err instanceof Error ? err.message : "Unknown error");
    }
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
  };

  const isConnected = signerStatus.isConnected || !!walletAddress;

  const tabs: { id: TabId; label: string; icon: React.ReactNode }[] = [
    { id: "accounts", label: "Virtual Accounts", icon: <CreditCard className="h-4 w-4" /> },
    { id: "receive", label: "Receive", icon: <ArrowDownToLine className="h-4 w-4" /> },
    { id: "send", label: "Send / Withdraw", icon: <ArrowUpFromLine className="h-4 w-4" /> },
    { id: "fx", label: "Exchange rates", icon: <Banknote className="h-4 w-4" /> },
    { id: "withdraw-info", label: "Withdraw methods", icon: <Info className="h-4 w-4" /> },
  ];

  if (!isConnected) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-background to-muted/30">
        <Header />
        <main className="container mx-auto px-4 py-12 flex flex-col items-center justify-center gap-4">
          <Wallet className="h-12 w-12 text-muted-foreground" />
          <p className="text-muted-foreground">Connect your wallet to use the BCB dashboard.</p>
          <Button asChild>
            <Link href="/">Go to login</Link>
          </Button>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/30">
      <Header />
      <main className="container mx-auto px-4 py-8">
        <Card className="max-w-3xl mx-auto">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CreditCard className="h-6 w-6" />
              BCB Dashboard — Virtual IBAN &amp; Payments
            </CardTitle>
            <CardDescription>
              Bermuda Commercial Bank. Create virtual accounts (one per currency), receive money,
              check balances and transactions, send to other banks (SWIFT), and see FX rates.
              Scoped to your connected wallet.
            </CardDescription>
            <a
              href="https://www.bcb.bm/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-primary hover:underline inline-flex items-center gap-1"
            >
              BCB Website <ExternalLink className="h-3 w-3" />
            </a>
          </CardHeader>
          <CardContent>
            <div className="relative z-20 flex flex-wrap gap-2 border-b mb-6" role="tablist" aria-label="BCB dashboard tabs">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === t.id}
                  onClick={() => setActiveTab(t.id)}
                  className={cn(
                    "relative z-20 flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-t-md cursor-pointer",
                    activeTab === t.id ? "bg-primary text-primary-foreground" : "hover:bg-muted"
                  )}
                >
                  {t.icon}
                  {t.label}
                </button>
              ))}
            </div>

            {/* Tab: Virtual Accounts */}
            {activeTab === "accounts" && (
              <div className="space-y-8">
                <div>
                  <h3 className="font-semibold mb-2">My virtual accounts</h3>
                  <Button variant="outline" size="sm" onClick={fetchAccounts} disabled={accountsLoading}>
                    {accountsLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                    <span className="ml-2">Refresh</span>
                  </Button>
                  {accounts.length === 0 && !accountsLoading && (
                    <p className="text-sm text-muted-foreground mt-2">No accounts yet. Create one below.</p>
                  )}
                  <ul className="mt-2 space-y-2">
                    {accounts.map((a) => (
                      <li
                        key={a.virtualAccountNumber}
                        className="flex flex-wrap items-center gap-2 text-sm p-2 rounded bg-muted/50"
                      >
                        <span className="font-mono">{a.virtualAccountNumber}</span>
                        <span className="text-muted-foreground">({a.currency})</span>
                        {a.balance != null && (
                          <span className="font-medium" title={`Balance in ${a.currency}`}>
                            {formatBalance(a.balance.currency, a.balance.amount)}
                          </span>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          onClick={() => handleCopy(a.virtualAccountNumber)}
                          aria-label="Copy account number"
                        >
                          <Copy className="h-3 w-3" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="font-semibold mb-2">Create one virtual account</h3>
                  <form onSubmit={handleCreateSingle} className="flex flex-wrap gap-4 items-end">
                    <div className="space-y-1">
                      <Label>Currency</Label>
                      <select
                        value={createCurrency}
                        onChange={(e) => setCreateCurrency(e.target.value)}
                        className="flex h-10 rounded-md border border-input bg-background px-3 py-2 w-24"
                      >
                        {CURRENCIES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1 flex-1 min-w-[180px]">
                      <Label>Account holder name</Label>
                      <Input
                        value={createName}
                        onChange={(e) => setCreateName(e.target.value)}
                        placeholder="Your name"
                        required
                      />
                    </div>
                    <Button type="submit" disabled={createStatus === "loading"}>
                      {createStatus === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create"}
                    </Button>
                  </form>
                  {createStatus === "err" && (
                    <p className="text-destructive text-sm mt-2 flex items-center gap-1">
                      <AlertCircle className="h-4 w-4" />{createError}
                    </p>
                  )}
                  {createJob && (
                    <p className="text-sm text-muted-foreground mt-2">
                      Job created. Refresh list in a few seconds or poll job result.
                    </p>
                  )}
                </div>

                <div>
                  <h3 className="font-semibold mb-2">Create virtual accounts for multiple currencies</h3>
                  <p className="text-sm text-muted-foreground mb-2">One virtual account per currency (child accounts from your BCB parent).</p>
                  <form onSubmit={handleCreateMulti} className="space-y-4">
                    <div className="space-y-1">
                      <Label>Account holder name</Label>
                      <Input value={multiName} onChange={(e) => setMultiName(e.target.value)} placeholder="Your name" required />
                    </div>
                    <div className="space-y-1">
                      <Label>Currencies (one VA per currency)</Label>
                      <div className="flex flex-wrap gap-2">
                        {CURRENCIES.map((c) => (
                          <label key={c} className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={multiCurrencies.includes(c)}
                              onChange={(e) =>
                                setMultiCurrencies((prev) =>
                                  e.target.checked ? [...prev, c] : prev.filter((x) => x !== c)
                                )
                              }
                            />
                            {c}
                          </label>
                        ))}
                      </div>
                    </div>
                    <Button type="submit" disabled={multiStatus === "loading" || multiCurrencies.length === 0}>
                      {multiStatus === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create all"}
                    </Button>
                  </form>
                  {multiStatus === "err" && (
                    <p className="text-destructive text-sm mt-2 flex items-center gap-1">
                      <AlertCircle className="h-4 w-4" />{multiError}
                    </p>
                  )}
                  {multiJob && (
                    <p className="text-sm text-muted-foreground mt-2">
                      Batch job created. Refresh list in a few seconds.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Tab: Receive */}
            {activeTab === "receive" && (
              <div className="space-y-6 max-w-3xl">
                <div>
                  <h3 className="font-semibold mb-2">Receive money — share these with the payer</h3>
                  <p className="text-sm text-muted-foreground mb-2">Payer needs both Account number and BIC. One virtual account per currency.</p>
                  {accounts.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Create virtual accounts in the Accounts tab first.</p>
                  ) : (
                    <div className="space-y-4">
                      {accounts.map((a) => (
                        <Card key={a.virtualAccountNumber}>
                          <CardContent className="pt-4">
                            <p className="text-sm font-medium text-muted-foreground">{a.currency} account</p>
                            {a.balance != null && (
                              <p className="text-sm font-semibold mt-1">
                                Balance: {formatBalance(a.balance.currency, a.balance.amount)}
                              </p>
                            )}
                            <p className="font-mono text-sm mt-1">Account number: {a.virtualAccountNumber}</p>
                            <p className="font-mono text-sm">BIC: {a.bicCode}</p>
                            <div className="flex gap-2 mt-2">
                              <Button size="sm" variant="outline" onClick={() => handleCopy(`${a.virtualAccountNumber} ${a.bicCode}`)}>
                                <Copy className="h-3 w-3 mr-1" /> Copy
                              </Button>
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <h3 className="font-semibold mb-2">Fetch deposits for an account</h3>
                  <form onSubmit={handleFetchDeposits} className="flex gap-2 flex-wrap items-end">
                    <div className="space-y-1">
                      <Label>Virtual account number</Label>
                      <Input
                        value={depositAccount}
                        onChange={(e) => setDepositAccount(e.target.value)}
                        placeholder="e.g. 1000327642"
                        className="w-48"
                      />
                    </div>
                    <Button type="submit" disabled={depositStatus === "loading"}>
                      {depositStatus === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Fetch deposits"}
                    </Button>
                  </form>
                  {depositStatus === "err" && (
                    <p className="text-destructive text-sm mt-2 flex items-center gap-1">
                      <AlertCircle className="h-4 w-4" />{depositError}
                    </p>
                  )}
                  {depositStatus === "ok" && depositData != null && (
                    <pre className="text-xs bg-muted p-4 rounded overflow-auto max-h-60 mt-2">
                      {JSON.stringify(depositData, null, 2)}
                    </pre>
                  )}
                </div>

                <div className="rounded-md border bg-muted/20 p-4 space-y-3">
                  <h3 className="font-semibold">Simulate SWIFT deposit (UAT / sandbox)</h3>
                  <p className="text-sm text-muted-foreground">
                    Credits your virtual account for integration testing. BCB API: POST{" "}
                    <span className="font-mono text-xs">/v1/test-deposits/swift/simulate</span>. Requires{" "}
                    <span className="font-medium">simulate-deposit</span> on your API client. If you use a
                    Deposits webhook subscription, a notification may fire after simulation.
                  </p>
                  <form onSubmit={handleSimulateDeposit} className="space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1 md:col-span-2">
                        <Label htmlFor="sim-credit-va">Credit to (your VA number)</Label>
                        <Input
                          id="sim-credit-va"
                          value={simulateForm.creditAccountNumber}
                          onChange={(e) =>
                            setSimulateForm((s) => ({ ...s, creditAccountNumber: e.target.value }))
                          }
                          placeholder="e.g. 1000078766"
                          required
                          className="font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="sim-currency">Currency</Label>
                        <select
                          id="sim-currency"
                          value={simulateForm.currency}
                          onChange={(e) =>
                            setSimulateForm((s) => ({ ...s, currency: e.target.value }))
                          }
                          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2"
                        >
                          {CURRENCIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="sim-amount">Amount</Label>
                        <Input
                          id="sim-amount"
                          value={simulateForm.amount}
                          onChange={(e) => setSimulateForm((s) => ({ ...s, amount: e.target.value }))}
                          placeholder="5000.00"
                          required
                        />
                      </div>
                      <div className="space-y-1 md:col-span-2">
                        <Label htmlFor="sim-ext-acct">External / ordering account (IBAN or test ID)</Label>
                        <Input
                          id="sim-ext-acct"
                          value={simulateForm.externalAccountNumber}
                          onChange={(e) =>
                            setSimulateForm((s) => ({ ...s, externalAccountNumber: e.target.value }))
                          }
                          required
                          className="font-mono text-sm"
                        />
                      </div>
                      <div className="space-y-1 md:col-span-2">
                        <Label htmlFor="sim-ordering-bank">Ordering bank BIC</Label>
                        <Input
                          id="sim-ordering-bank"
                          value={simulateForm.orderingBank}
                          onChange={(e) =>
                            setSimulateForm((s) => ({ ...s, orderingBank: e.target.value }))
                          }
                          placeholder="DEUTDEFF"
                          required
                          className="font-mono"
                        />
                      </div>
                      <div className="space-y-1 md:col-span-2">
                        <Label htmlFor="sim-ordering-customer">Ordering customer (1–4 lines, max 35 chars each)</Label>
                        <textarea
                          id="sim-ordering-customer"
                          value={simulateForm.orderingCustomerText}
                          onChange={(e) =>
                            setSimulateForm((s) => ({ ...s, orderingCustomerText: e.target.value }))
                          }
                          rows={3}
                          className="flex min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm leading-5 resize-y"
                          aria-label="Ordering customer lines"
                        />
                      </div>
                      <div className="space-y-1 md:col-span-2">
                        <Label htmlFor="sim-remittance">Remittance (1–4 lines, max 35 chars each)</Label>
                        <textarea
                          id="sim-remittance"
                          value={simulateForm.remittanceText}
                          onChange={(e) =>
                            setSimulateForm((s) => ({ ...s, remittanceText: e.target.value }))
                          }
                          rows={2}
                          className="flex min-h-16 w-full rounded-md border border-input bg-background px-3 py-2 text-sm leading-5 resize-y"
                          aria-label="Remittance lines"
                        />
                      </div>
                    </div>
                    <Button type="submit" disabled={simulateStatus === "loading"}>
                      {simulateStatus === "loading" ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        "Simulate deposit"
                      )}
                    </Button>
                  </form>
                  {simulateStatus === "err" && (
                    <p className="text-destructive text-sm flex items-center gap-1">
                      <AlertCircle className="h-4 w-4" />
                      {simulateError}
                    </p>
                  )}
                  {simulateStatus === "ok" && simulateResult != null && (
                    <pre className="text-xs bg-muted p-4 rounded overflow-auto max-h-60">
                      {JSON.stringify(simulateResult, null, 2)}
                    </pre>
                  )}
                </div>

                <div>
                  <h3 className="font-semibold mb-2">Balances</h3>
                  <Button onClick={handleFetchBalances} disabled={balancesLoading}>
                    {balancesLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                    <span className="ml-2">Fetch balances</span>
                  </Button>
                  {balancesData?.data && (
                    <ul className="mt-2 space-y-1 text-sm">
                      {balancesData.data.map((b) => (
                        <li key={b.accountNumber}>
                          {b.accountNumber}: {b.balance?.amount ?? "—"} {b.balance?.currency ?? ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h3 className="font-semibold mb-2">Transactions</h3>
                  <form onSubmit={handleFetchTx} className="flex gap-2 flex-wrap items-end">
                    <div className="space-y-1">
                      <Label>Virtual account number</Label>
                      <Input value={txAccount} onChange={(e) => setTxAccount(e.target.value)} placeholder="e.g. 1000327642" className="w-48" />
                    </div>
                    <Button type="submit" disabled={txStatus === "loading"}>
                      {txStatus === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Fetch transactions"}
                    </Button>
                  </form>
                  {txStatus === "err" && (
                    <p className="text-destructive text-sm mt-2 flex items-center gap-1">
                      <AlertCircle className="h-4 w-4" />{txError}
                    </p>
                  )}
                  {txStatus === "ok" && txData != null && (
                    <pre className="text-xs bg-muted p-4 rounded overflow-auto max-h-60 mt-2">
                      {JSON.stringify(txData, null, 2)}
                    </pre>
                  )}
                </div>
              </div>
            )}

            {/* Tab: Send / Withdraw */}
            {activeTab === "send" && (
              <div className="space-y-6 max-w-3xl">
                <p className="text-sm text-muted-foreground">
                  External SWIFT (non-BCB bank), internal VA→VA via parent account (two API steps), or BCB
                  internal transfer (single POST; BCB currently requires matching debit/credit currency on this endpoint).
                </p>
                <form onSubmit={handleSend} className="space-y-4 rounded-md border bg-muted/20 p-4">
                  <div className="space-y-2">
                    <Label>Transfer type</Label>
                    <select
                      value={sendMode}
                      onChange={(e) => {
                        setSendMode(e.target.value as "swift" | "internal_va" | "internal_bcb");
                        setSendStatus("idle");
                        setSendError("");
                        setInternalResult(null);
                        setInternalBcbResult(null);
                      }}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2"
                      aria-label="Transfer type"
                    >
                      <option value="swift">External payment (SWIFT)</option>
                      <option value="internal_va">Internal: VA → VA via parent (2 steps)</option>
                      <option value="internal_bcb">
                        Internal: BCB API (1 step; same-currency — cross-currency not on API yet)
                      </option>
                    </select>
                  </div>

                  {sendMode === "swift" ? (
                    <>
                      <div className="space-y-2">
                        <Label>Source account (your BCB virtual account number)</Label>
                        <Input
                          value={sendForm.debtorAccount}
                          onChange={(e) => setSendForm((s) => ({ ...s, debtorAccount: e.target.value }))}
                          placeholder="Your virtual account number"
                          required
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Per BCB: source is your VA in its own currency;{" "}
                        <span className="font-medium">instructed currency</span> is the currency the beneficiary
                        should <span className="font-medium">receive</span> (BCB handles conversion when applicable).
                        UAT: any valid beneficiary details; you have SWIFT permissions.
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label>Instructed amount — beneficiary receives (ISO currency)</Label>
                          <select
                            value={sendForm.currency}
                            onChange={(e) => setSendForm((s) => ({ ...s, currency: e.target.value }))}
                            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2"
                            aria-label="Currency the beneficiary should receive"
                          >
                            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                          </select>
                        </div>
                        <div className="space-y-2">
                          <Label>Amount (in instructed currency above)</Label>
                          <Input
                            type="text"
                            value={sendForm.amount}
                            onChange={(e) => setSendForm((s) => ({ ...s, amount: e.target.value }))}
                            placeholder="100.00"
                            required
                          />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label>Recipient IBAN / account number</Label>
                        <Input
                          value={sendForm.creditorIban}
                          onChange={(e) => setSendForm((s) => ({ ...s, creditorIban: e.target.value }))}
                          placeholder="DE89 3704 0044 0532 0130 00"
                          className="font-mono text-sm"
                          required
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Recipient name</Label>
                        <Input
                          value={sendForm.creditorName}
                          onChange={(e) => setSendForm((s) => ({ ...s, creditorName: e.target.value }))}
                          placeholder="Jane Smith"
                          required
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Recipient bank BIC/SWIFT</Label>
                        <Input
                          value={sendForm.creditorBic}
                          onChange={(e) => setSendForm((s) => ({ ...s, creditorBic: e.target.value }))}
                          placeholder="COBADEFFXXX"
                          className="font-mono"
                          required
                        />
                      </div>
                    </>
                  ) : sendMode === "internal_bcb" ? (
                    <>
                      <div className="text-sm text-muted-foreground space-y-2">
                        <p>
                          Maps to <span className="font-mono text-xs">POST /v1/internal-transfers</span>. BCB
                          confirmed <span className="font-medium">cross-currency on this endpoint is not enabled yet</span>{" "}
                          (roadmap TBD). Use <span className="font-medium">matching</span> debit and credit currencies
                          (same as both VAs’ currency). Internal USD VA → EUR VA is{" "}
                          <span className="font-medium">not currently supported</span> via API — use SWIFT or wait for
                          their internal FX product.
                        </p>
                        <p className="rounded-md border bg-background/60 px-3 py-2 text-xs">
                          Same-currency example: debit VA + USD, credit VA + USD, amount in USD. Optional ISO overrides
                          below if your VA currency is not in the dropdown.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label>Debit account number</Label>
                          <Input
                            value={internalBcbForm.debitAccountNumber}
                            onChange={(e) =>
                              setInternalBcbForm((s) => ({ ...s, debitAccountNumber: e.target.value }))
                            }
                            placeholder="Source VA number"
                            required
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Debit currency</Label>
                          <select
                            value={internalBcbForm.debitAmountCurrency}
                            onChange={(e) =>
                              setInternalBcbForm((s) => ({ ...s, debitAmountCurrency: e.target.value }))
                            }
                            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2"
                          >
                            {CURRENCIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-2">
                          <Label>Credit account number</Label>
                          <Input
                            value={internalBcbForm.creditAccountNumber}
                            onChange={(e) =>
                              setInternalBcbForm((s) => ({ ...s, creditAccountNumber: e.target.value }))
                            }
                            placeholder="Destination VA number"
                            required
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Credit currency</Label>
                          <select
                            value={internalBcbForm.creditAmountCurrency}
                            onChange={(e) =>
                              setInternalBcbForm((s) => ({ ...s, creditAmountCurrency: e.target.value }))
                            }
                            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2"
                          >
                            {CURRENCIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-2 md:col-span-2">
                          <Label htmlFor="bcb-dr-ovr">Debit currency override (optional, ISO 4217)</Label>
                          <Input
                            id="bcb-dr-ovr"
                            value={internalBcbForm.debitCurrencyOverride}
                            onChange={(e) =>
                              setInternalBcbForm((s) => ({
                                ...s,
                                debitCurrencyOverride: e.target.value.toUpperCase().slice(0, 3),
                              }))
                            }
                            placeholder="Leave empty to use dropdown"
                            maxLength={3}
                            className="font-mono uppercase max-w-[14rem]"
                            aria-label="Optional 3-letter debit currency override"
                          />
                        </div>
                        <div className="space-y-2 md:col-span-2">
                          <Label htmlFor="bcb-cr-ovr">Credit currency override (optional, ISO 4217)</Label>
                          <Input
                            id="bcb-cr-ovr"
                            value={internalBcbForm.creditCurrencyOverride}
                            onChange={(e) =>
                              setInternalBcbForm((s) => ({
                                ...s,
                                creditCurrencyOverride: e.target.value.toUpperCase().slice(0, 3),
                              }))
                            }
                            placeholder="Leave empty to use dropdown"
                            maxLength={3}
                            className="font-mono uppercase max-w-[14rem]"
                            aria-label="Optional 3-letter credit currency override"
                          />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label>Amount (debit amount)</Label>
                        <Input
                          value={internalBcbForm.amount}
                          onChange={(e) => setInternalBcbForm((s) => ({ ...s, amount: e.target.value }))}
                          placeholder="100.00"
                          required
                        />
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label>End-to-end ID (optional)</Label>
                          <Input
                            value={internalBcbForm.endToEndIdentification}
                            onChange={(e) =>
                              setInternalBcbForm((s) => ({ ...s, endToEndIdentification: e.target.value }))
                            }
                            placeholder="REF-2026-001"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Remittance (optional)</Label>
                          <Input
                            value={internalBcbForm.remittanceInformation}
                            onChange={(e) =>
                              setInternalBcbForm((s) => ({ ...s, remittanceInformation: e.target.value }))
                            }
                            placeholder="Internal transfer test"
                          />
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-sm text-muted-foreground space-y-1">
                        <p>
                          BCB UAT: debit source VA to your <span className="font-medium">parent</span> account,
                          then credit destination VA <span className="font-medium">from the same parent</span>.
                          Do not use the settlement account on step 1 — use the parent BCB assigns per VA.
                        </p>
                        <p>
                          Use this mode when <span className="font-medium">both VAs share the same currency</span>{" "}
                          (e.g. GBP → GBP). When source and destination VAs use{" "}
                          <span className="font-medium">different</span> currencies, use{" "}
                          <span className="font-medium">Internal: BCB API</span> below (
                          <span className="font-mono text-xs">POST /v1/internal-transfers</span> with internal FX
                          enabled).
                        </p>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label>Source VA (A)</Label>
                          <Input
                            value={internalForm.sourceVa}
                            onChange={(e) => setInternalForm((s) => ({ ...s, sourceVa: e.target.value }))}
                            placeholder="Source virtual account number"
                            required
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Destination VA (B)</Label>
                          <Input
                            value={internalForm.destinationVa}
                            onChange={(e) => setInternalForm((s) => ({ ...s, destinationVa: e.target.value }))}
                            placeholder="Destination virtual account number"
                            required
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="space-y-2 md:col-span-2">
                          <Label>Parent account number (BCB)</Label>
                          <Input
                            value={internalForm.parentAccount}
                            onChange={(e) => setInternalForm((s) => ({ ...s, parentAccount: e.target.value }))}
                            placeholder="e.g. 1000408197 (parent — ask BCB per VA)"
                            required
                            className="font-mono"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Currency</Label>
                          <select
                            value={internalForm.currency}
                            onChange={(e) => setInternalForm((s) => ({ ...s, currency: e.target.value }))}
                            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2"
                          >
                            {CURRENCIES.map((c) => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label>Amount</Label>
                        <Input
                          value={internalForm.amount}
                          onChange={(e) => setInternalForm((s) => ({ ...s, amount: e.target.value }))}
                          placeholder="100.00"
                          required
                        />
                      </div>
                    </>
                  )}

                  <Button type="submit" disabled={sendStatus === "loading"}>
                    {sendStatus === "loading" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : sendMode === "swift" ? (
                      "Send payment"
                    ) : sendMode === "internal_bcb" ? (
                      "Submit internal transfer"
                    ) : (
                      "Transfer VA A -> VA B"
                    )}
                  </Button>
                </form>
                {sendStatus === "err" && (
                  <p className="text-destructive text-sm flex items-center gap-1">
                    <AlertCircle className="h-4 w-4" />{sendError}
                  </p>
                )}
                {sendStatus === "ok" && (
                  <p className="text-sm text-green-600">
                    {sendMode === "swift"
                      ? "Payment initiated."
                      : sendMode === "internal_bcb"
                        ? "Internal transfer submitted."
                        : "Internal transfer completed (2 steps)."}
                  </p>
                )}
                {sendMode === "swift" && lastSwiftIdempotencyKey && (
                  <p className="text-xs text-muted-foreground">
                    Idempotency-Key: <span className="font-mono">{lastSwiftIdempotencyKey}</span>
                  </p>
                )}
                {sendMode === "swift" && lastSwiftPaymentId && (
                  <div className="space-y-2">
                    <p className="text-xs text-muted-foreground">
                      Payment ID: <span className="font-mono">{lastSwiftPaymentId}</span>
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleCheckSwiftStatus}
                      disabled={swiftStatusLoading}
                    >
                      {swiftStatusLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Check payment status"}
                    </Button>
                    {swiftStatusError && (
                      <p className="text-destructive text-sm flex items-center gap-1">
                        <AlertCircle className="h-4 w-4" />
                        {swiftStatusError}
                      </p>
                    )}
                    {swiftStatusData != null && (
                      <pre className="text-xs bg-muted p-3 rounded overflow-auto max-h-60">
                        {JSON.stringify(swiftStatusData, null, 2)}
                      </pre>
                    )}
                  </div>
                )}
                {sendMode === "internal_va" && internalResult != null && (
                  <pre className="text-xs bg-muted p-3 rounded overflow-auto max-h-60 break-all">
                    {JSON.stringify(internalResult, null, 2)}
                  </pre>
                )}
                {sendMode === "internal_bcb" && internalBcbResult != null && (
                  <pre className="text-xs bg-muted p-3 rounded overflow-auto max-h-60 break-all">
                    {JSON.stringify(internalBcbResult, null, 2)}
                  </pre>
                )}

                <div className="border rounded-md p-4 space-y-3">
                  <h3 className="font-semibold">Deposits webhook (UAT)</h3>
                  <p className="text-sm text-muted-foreground">
                    Paste your callback URL (e.g. `webhook.site`) and subscribe to{" "}
                    <span className="font-medium">Deposits</span> notifications.
                  </p>
                  <form onSubmit={handleSubscribeDepositsWebhook} className="space-y-3">
                    <div className="space-y-1">
                      <Label>Callback URL</Label>
                      <Input
                        value={depositsWebhookUrl}
                        onChange={(e) => setDepositsWebhookUrl(e.target.value)}
                        placeholder="https://webhook.site/..."
                        required
                      />
                    </div>
                    <div className="flex flex-wrap gap-2 items-end">
                      <Button type="submit" disabled={depositsWebhookStatus === "loading"}>
                        {depositsWebhookStatus === "loading" ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          "Subscribe Deposits webhook"
                        )}
                      </Button>
                      {depositsWebhookStatus === "err" && (
                        <p className="text-destructive text-sm flex items-center gap-1">
                          <AlertCircle className="h-4 w-4" />
                          {depositsWebhookError}
                        </p>
                      )}
                    </div>
                  </form>
                  {depositsWebhookStatus === "ok" && depositsSubscriptionId && (
                    <p className="text-sm text-muted-foreground">
                      Subscription created. Subscription ID:{" "}
                      <span className="font-mono">{depositsSubscriptionId}</span>
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Tab: FX */}
            {activeTab === "fx" && (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Get exchange rates for converting between currencies (e.g. USD to EUR for withdraw).
                </p>
                <form onSubmit={handleFxQuote} className="flex flex-wrap gap-4 items-end">
                  <div className="space-y-1">
                    <Label>From</Label>
                    <select
                      value={fxFrom}
                      onChange={(e) => setFxFrom(e.target.value)}
                      className="flex h-10 rounded-md border border-input bg-background px-3 py-2 w-24"
                    >
                      {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>To</Label>
                    <select
                      value={fxTo}
                      onChange={(e) => setFxTo(e.target.value)}
                      className="flex h-10 rounded-md border border-input bg-background px-3 py-2 w-24"
                    >
                      {CURRENCIES.filter((c) => c !== fxFrom).map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Amount</Label>
                    <Input type="text" value={fxAmount} onChange={(e) => setFxAmount(e.target.value)} placeholder="100" className="w-28" />
                  </div>
                  <Button type="submit" disabled={fxStatus === "loading" || fxFrom === fxTo}>
                    {fxStatus === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Get quote"}
                  </Button>
                </form>
                {fxStatus === "err" && (
                  <p className="text-destructive text-sm flex items-center gap-1">
                    <AlertCircle className="h-4 w-4" />{fxError}
                  </p>
                )}
                {fxQuote && (
                  <Card>
                    <CardContent className="pt-4">
                      <p className="text-sm">
                        {fxQuote.sourceCurrency?.amount} {fxQuote.sourceCurrency?.currency}
                        {" = "}
                        {fxQuote.targetCurrency?.amount} {fxQuote.targetCurrency?.currency}
                      </p>
                      {fxQuote.exchangeRate != null && (
                        <p className="text-sm text-muted-foreground">Rate: {fxQuote.exchangeRate}</p>
                      )}
                      {fxQuote.expiryDateTime && (
                        <p className="text-xs text-muted-foreground">
                          Quote expires: {new Date(fxQuote.expiryDateTime).toLocaleString()}
                        </p>
                      )}
                    </CardContent>
                  </Card>
                )}
              </div>
            )}

            {/* Tab: Withdraw methods info */}
            {activeTab === "withdraw-info" && (
              <Card className="bg-muted/30">
                <CardHeader>
                  <CardTitle className="text-lg">Withdraw methods (BCB)</CardTitle>
                  <CardDescription>
                    BCB Open Banking API supports the following. No PayPal, UPI, or crypto via
                    BCB — only bank transfers.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <p>
                    <strong>• Withdraw to another bank:</strong> Use the &quot;Send / Withdraw&quot;
                    tab. The recipient does <strong>not</strong> need a BCB account — they can have
                    an account at any bank (e.g. Chase, HSBC, any local bank). You need their
                    IBAN or account number, full name, and their <strong>bank&apos;s</strong> BIC/SWIFT
                    (so the payment is routed to the right bank). BCB sends the money via SWIFT to
                    that bank, which credits the recipient.
                  </p>
                  <p>
                    <strong>• Exchange rate:</strong> Use the &quot;Exchange rates&quot; tab to get
                    FX quotes. For payments in another currency, the same quote can be applied when
                    you send (BCB applies it automatically within expiry).
                  </p>
                  <p>
                    <strong>• PayPal / UPI / crypto:</strong> Not available via BCB API. To offer
                    those, integrate additional providers (e.g. PayPal API, UPI gateway, crypto
                    on/off ramp) and use BCB for bank-based flows only.
                  </p>
                </CardContent>
              </Card>
            )}
          </CardContent>
        </Card>
      </main>
      {crossCurrencySwiftModal != null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Cross-currency transfer guidance"
        >
          <Card className="w-full max-w-lg">
            <CardHeader>
              <CardTitle>Cross-currency VA transfer guidance</CardTitle>
              <CardDescription>
                Internal cross-currency VA -&gt; VA is not available on BCB APIs yet. Use SWIFT flow
                instead and share these destination bank details.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="rounded-md border bg-muted/30 p-3">
                You selected <span className="font-medium">{crossCurrencySwiftModal.sourceCurrency}</span> -&gt;{" "}
                <span className="font-medium">{crossCurrencySwiftModal.destinationCurrency}</span>. Please ask
                the sender to use their bank app and send via <span className="font-medium">SWIFT</span> to
                the details below.
              </p>
              <div className="space-y-2 rounded-md border p-3">
                <p>
                  <span className="text-muted-foreground">Destination VA number:</span>{" "}
                  <span className="font-mono">{crossCurrencySwiftModal.destinationAccount}</span>
                </p>
                <p>
                  <span className="text-muted-foreground">Destination currency:</span>{" "}
                  <span className="font-medium">{crossCurrencySwiftModal.destinationCurrency}</span>
                </p>
                {crossCurrencySwiftModal.destinationBic && (
                  <p>
                    <span className="text-muted-foreground">BCB BIC/SWIFT:</span>{" "}
                    <span className="font-mono">{crossCurrencySwiftModal.destinationBic}</span>
                  </p>
                )}
                {crossCurrencySwiftModal.destinationHolderName && (
                  <p>
                    <span className="text-muted-foreground">Account holder:</span>{" "}
                    <span>{crossCurrencySwiftModal.destinationHolderName}</span>
                  </p>
                )}
                {crossCurrencySwiftModal.destinationAccountName && (
                  <p>
                    <span className="text-muted-foreground">Account name:</span>{" "}
                    <span>{crossCurrencySwiftModal.destinationAccountName}</span>
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    handleCopy(
                      `Send via SWIFT\nVA: ${crossCurrencySwiftModal.destinationAccount}\nCurrency: ${crossCurrencySwiftModal.destinationCurrency}\nBIC: ${crossCurrencySwiftModal.destinationBic ?? "N/A"}`
                    )
                  }
                >
                  <Copy className="mr-2 h-4 w-4" />
                  Copy details
                </Button>
                <Button type="button" onClick={() => setCrossCurrencySwiftModal(null)}>
                  Close
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

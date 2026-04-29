-- CreateTable
CREATE TABLE "UserWallet" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "walletAddress" TEXT NOT NULL,
    "clientReference" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "VirtualAccountLink" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "walletId" INTEGER NOT NULL,
    "virtualAccountNumber" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "bicCode" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VirtualAccountLink_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "UserWallet" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "UserWallet_walletAddress_key" ON "UserWallet"("walletAddress");

-- CreateIndex
CREATE UNIQUE INDEX "UserWallet_clientReference_key" ON "UserWallet"("clientReference");

-- CreateIndex
CREATE UNIQUE INDEX "VirtualAccountLink_virtualAccountNumber_key" ON "VirtualAccountLink"("virtualAccountNumber");

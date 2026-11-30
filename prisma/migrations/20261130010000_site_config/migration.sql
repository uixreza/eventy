-- CreateTable
CREATE TABLE "SiteConfig" (
    "id" TEXT NOT NULL DEFAULT 'primary',
    "supportPhone" TEXT NOT NULL DEFAULT '۰۲۱-۹۱۰۰۱۲۳۴',
    "maxJoinNumber" INTEGER NOT NULL DEFAULT 500,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteConfig_pkey" PRIMARY KEY ("id")
);

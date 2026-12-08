-- Fijaciones de precio de Cacao anulables con motivo (solo registro: el servidor las crea al arrancar).
ALTER TABLE IF EXISTS "CacaoPriceFixing" ADD COLUMN IF NOT EXISTS "voidedAt" TIMESTAMP(3);
ALTER TABLE IF EXISTS "CacaoPriceFixing" ADD COLUMN IF NOT EXISTS "voidedBy" INTEGER;
ALTER TABLE IF EXISTS "CacaoPriceFixing" ADD COLUMN IF NOT EXISTS "voidReason" TEXT;

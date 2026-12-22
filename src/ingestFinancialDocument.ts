/**
 * @suranyx/ledger-core — Unified Zero-Auth Financial Document Ingestion Pipeline
 */

import { getISTDateString } from "./internal/dates.js";
import type { ZipArchiveEntryMeta } from "./internal/parserBombGuards.js";
import type {
  AdapterParseContext,
  CanonicalIngestionBundle,
  DocumentAdapter,
  DocumentFormat,
} from "./cfir/types.js";
import {
  UnsupportedFormatError,
  detectDocumentProfile,
} from "./detector/detectDocumentProfile.js";
import { assertSafeZipXlsxArchive } from "./parsers/safeTextParsers.js";
import { bankStatementCsvAdapter } from "./adapters/bank/bankStatementCsvAdapter.js";
import { tallyPrimeXmlAdapter } from "./adapters/indian-erp/tallyPrimeXmlAdapter.js";
import { zohoBooksExportAdapter } from "./adapters/indian-erp/zohoBooksExportAdapter.js";
import { indianSmeErpCsvAdapter } from "./adapters/indian-erp/indianSmeErpCsvAdapter.js";
import { gstPortalJsonAdapter } from "./adapters/indian-tax/gstPortalJsonAdapter.js";
import { incomeTaxPortalAdapter } from "./adapters/indian-tax/incomeTaxPortalAdapter.js";
import { iso20022Camt053Adapter } from "./adapters/global/iso20022Camt053Adapter.js";
import { ofxQfxAdapter } from "./adapters/global/ofxQfxAdapter.js";
import { swiftMt940Adapter } from "./adapters/global/swiftMt940Adapter.js";
import { qboXeroSaftAdapter } from "./adapters/global/qboXeroSaftAdapter.js";
import { paymentGatewaySettlementAdapter } from "./adapters/gateways/paymentGatewaySettlementAdapter.js";

const ALL_ADAPTERS: readonly DocumentAdapter[] = [
  bankStatementCsvAdapter,
  tallyPrimeXmlAdapter,
  zohoBooksExportAdapter,
  indianSmeErpCsvAdapter,
  gstPortalJsonAdapter,
  incomeTaxPortalAdapter,
  iso20022Camt053Adapter,
  ofxQfxAdapter,
  swiftMt940Adapter,
  qboXeroSaftAdapter,
  paymentGatewaySettlementAdapter,
];

const ADAPTER_REGISTRY = new Map<DocumentFormat, DocumentAdapter>();
for (const adapter of ALL_ADAPTERS) {
  for (const format of adapter.supportedFormats) {
    ADAPTER_REGISTRY.set(format, adapter);
  }
}

export function getRegisteredAdapterForFormat(format: DocumentFormat): DocumentAdapter | undefined {
  return ADAPTER_REGISTRY.get(format);
}

export function listSupportedDocumentFormats(): readonly DocumentFormat[] {
  return Array.from(ADAPTER_REGISTRY.keys());
}

export interface IngestFinancialDocumentOptions {
  readonly fileName: string;
  readonly importedAtIst?: string;
  readonly buyerGstin?: string;
  readonly defaultCurrency?: string;
  readonly zipArchiveManifest?: readonly ZipArchiveEntryMeta[];
}

export function ingestFinancialDocument(
  input: Uint8Array | string,
  options: IngestFinancialDocumentOptions
): CanonicalIngestionBundle {
  if (options.zipArchiveManifest) {
    assertSafeZipXlsxArchive(options.zipArchiveManifest);
  }

  const detection = detectDocumentProfile(input, options.fileName);
  const adapter = ADAPTER_REGISTRY.get(detection.profile.format);
  if (!adapter) {
    throw new UnsupportedFormatError(
      `No adapter registered for detected format "${detection.profile.format}".`
    );
  }

  const importedAtIst = options.importedAtIst ?? `${getISTDateString()}T00:00:00+05:30`;
  const ctx: AdapterParseContext = {
    fileName: detection.profile.sanitizedFileName,
    fileSha256: detection.profile.fileSha256,
    byteLength: detection.profile.byteLength,
    importedAtIst,
    profile: detection.profile,
    ...(options.buyerGstin ? { buyerGstin: options.buyerGstin } : {}),
    ...(options.defaultCurrency ? { defaultCurrency: options.defaultCurrency } : {}),
  };

  return adapter.parse(detection.decodedText, ctx);
}

import type {
  AppState,
  CustomerProfile,
  ReceivableItem,
  SaleRecord,
} from '../types/erp';

export interface CustomerHistorySummary {
  key: string;
  profileId?: string;
  name: string;
  alias?: string;
  phone?: string;
  city?: string;
  social?: string;
  idDoc?: string;
  notes?: string;
  legacyAliases?: string[];
  legacyPhones?: string[];
  profileEditedAt?: string;
  createdAt?: string;
  purchaseCount: number;
  totalSpentUsd: number;
  lastPurchaseDate?: string;
  lastPurchaseInvoice?: string;
  lastPurchaseSummary?: string;
  lastPurchaseAmountUsd?: number;
  updatedAt: string;
}

export interface CustomerManagementEntry extends CustomerHistorySummary {
  totalUnits: number;
  avgTicketUsd: number;
  firstPurchaseDate?: string;
  lastActivityDate: string;
  pendingCxcUsd: number;
  pendingCxcCount: number;
  sales: SaleRecord[];
  activeReceivables: ReceivableItem[];
  settledReceivables: ReceivableItem[];
  knownNames: string[];
  knownPhones: string[];
}

export interface CustomerStatusEvaluation {
  status: 'anonymous' | 'new' | 'frequent';
  matchedCustomer: CustomerHistorySummary | null;
  purchaseCount: number;
  totalSpentUsd: number;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function normalizeCustomerText(value?: string): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

export function normalizePhoneDigits(phone?: string): string {
  return String(phone ?? '').replace(/\D/g, '');
}

export function isWalkInCustomerName(name?: string): boolean {
  const norm = normalizeCustomerText(name);
  return norm === '' || norm === 'cliente mostrador' || norm === 'mostrador';
}

function summarizeSaleItems(sale: SaleRecord): string {
  if (sale.items && sale.items.length > 0) {
    if (sale.items.length === 1) {
      const it = sale.items[0];
      return `${it.quantity}x ${it.modelLabel} (${it.size})`;
    }
    return `${sale.quantity} prendas (${sale.items.length} modelos)`;
  }
  return `${sale.quantity}x ${sale.modelLabel}`;
}

function getSaleTotalUnits(sale: SaleRecord): number {
  if (sale.items && sale.items.length > 0) {
    return sale.items.reduce(
      (sum, item) => sum + Math.max(0, Number(item.quantity) || 0),
      0,
    );
  }
  return Math.max(1, Number(sale.quantity) || 1);
}

function getSaleEffectiveDate(sale: SaleRecord): string {
  return sale.createdAt || sale.saleDate || '';
}

function collectUniqueStrings(
  existing: string[],
  candidate?: string,
): string[] {
  const clean = candidate?.trim();
  if (!clean) return existing;
  if (existing.includes(clean)) return existing;
  return [...existing, clean];
}

export function buildCustomerDirectory(
  sales: SaleRecord[],
  profiles: CustomerProfile[] = [],
): CustomerHistorySummary[] {
  const entries: CustomerHistorySummary[] = [];
  const profileIdIndex = new Map<string, number>();
  const nameIndex = new Map<string, number>();
  const phoneIndex = new Map<string, number>();

  const registerIndices = (
    idx: number,
    normName: string,
    phoneDigits: string,
    profile?: CustomerProfile,
  ) => {
    if (profile?.id && !profileIdIndex.has(profile.id)) {
      profileIdIndex.set(profile.id, idx);
    }
    if (normName && !nameIndex.has(normName)) {
      nameIndex.set(normName, idx);
    }
    if (phoneDigits.length >= 7 && !phoneIndex.has(phoneDigits)) {
      phoneIndex.set(phoneDigits, idx);
    }
    for (const alias of profile?.legacyAliases ?? []) {
      const normAlias = normalizeCustomerText(alias);
      if (normAlias && !nameIndex.has(normAlias)) {
        nameIndex.set(normAlias, idx);
      }
    }
    for (const legacyPhone of profile?.legacyPhones ?? []) {
      const digits = normalizePhoneDigits(legacyPhone);
      if (digits.length >= 7 && !phoneIndex.has(digits)) {
        phoneIndex.set(digits, idx);
      }
    }
  };

  const findExistingIndex = (
    normName: string,
    phoneDigits: string,
    profileId?: string,
  ): number => {
    if (profileId && profileIdIndex.has(profileId)) {
      return profileIdIndex.get(profileId)!;
    }
    if (normName && nameIndex.has(normName)) {
      return nameIndex.get(normName)!;
    }
    if (phoneDigits.length >= 7 && phoneIndex.has(phoneDigits)) {
      return phoneIndex.get(phoneDigits)!;
    }
    return -1;
  };

  // Seed with explicit saved profiles first (may have 0 purchases)
  for (const profile of profiles) {
    if (!profile || typeof profile !== 'object') continue;
    const cleanName = profile.name?.trim();
    if (!cleanName || isWalkInCustomerName(cleanName)) continue;
    const normName = normalizeCustomerText(cleanName);
    const phoneDigits = normalizePhoneDigits(profile.phone);
    const existingIdx = findExistingIndex(normName, phoneDigits, profile.id);

    if (existingIdx >= 0) {
      const target = entries[existingIdx];
      target.profileId = target.profileId || profile.id;
      target.name = target.name || cleanName;
      target.alias = target.alias || profile.alias?.trim() || undefined;
      target.phone = target.phone || profile.phone?.trim() || undefined;
      target.city = target.city || profile.city?.trim() || undefined;
      target.social = target.social || profile.social?.trim() || undefined;
      target.idDoc = target.idDoc || profile.idDoc?.trim() || undefined;
      target.notes = target.notes || profile.notes?.trim() || undefined;
      target.profileEditedAt =
        target.profileEditedAt || profile.profileEditedAt || undefined;
      target.createdAt = target.createdAt || profile.createdAt || undefined;
      if (profile.updatedAt > target.updatedAt) {
        target.updatedAt = profile.updatedAt;
      }
      registerIndices(existingIdx, normName, phoneDigits, profile);
      continue;
    }

    const idx = entries.length;
    entries.push({
      key: profile.id || `cust-${normName}-${phoneDigits || idx}`,
      profileId: profile.id,
      name: cleanName,
      alias: profile.alias?.trim() || undefined,
      phone: profile.phone?.trim() || undefined,
      city: profile.city?.trim() || undefined,
      social: profile.social?.trim() || undefined,
      idDoc: profile.idDoc?.trim() || undefined,
      notes: profile.notes?.trim() || undefined,
      legacyAliases: profile.legacyAliases,
      legacyPhones: profile.legacyPhones,
      profileEditedAt: profile.profileEditedAt,
      createdAt: profile.createdAt,
      purchaseCount: 0,
      totalSpentUsd: 0,
      updatedAt: profile.updatedAt || profile.createdAt || '',
    });
    registerIndices(idx, normName, phoneDigits, profile);
  }

  // Sort sales oldest -> newest so latest metadata naturally wins when updating
  const orderedSales = [...sales].sort((a, b) =>
    getSaleEffectiveDate(a).localeCompare(getSaleEffectiveDate(b)),
  );

  for (const sale of orderedSales) {
    if (sale.voided) continue;
    const rawName = (sale.customerName || sale.debtorName || '').trim();
    if (isWalkInCustomerName(rawName)) continue;

    const normName = normalizeCustomerText(rawName);
    const phoneDigits = normalizePhoneDigits(sale.customerPhone);
    const existingIdx = findExistingIndex(normName, phoneDigits);
    const saleDate = getSaleEffectiveDate(sale);
    const saleSummary = summarizeSaleItems(sale);

    if (existingIdx >= 0) {
      const target = entries[existingIdx];
      target.purchaseCount += 1;
      target.totalSpentUsd = round2(target.totalSpentUsd + (sale.finalPrice || 0));

      // Keep explicitly edited profile fields authoritative over older historical sales
      const isProfileAuthoritative =
        Boolean(target.profileEditedAt) &&
        (!saleDate || saleDate <= (target.profileEditedAt ?? ''));

      if (!isProfileAuthoritative) {
        target.name = rawName;
        if (sale.customerPhone?.trim()) target.phone = sale.customerPhone.trim();
        if (sale.customerCity?.trim()) target.city = sale.customerCity.trim();
        if (sale.customerSocial?.trim()) target.social = sale.customerSocial.trim();
        if (sale.customerIdDoc?.trim()) target.idDoc = sale.customerIdDoc.trim();
      }

      if (!target.lastPurchaseDate || saleDate >= target.lastPurchaseDate) {
        target.lastPurchaseDate = saleDate;
        target.lastPurchaseInvoice = sale.invoiceNumber || sale.id;
        target.lastPurchaseSummary = saleSummary;
        target.lastPurchaseAmountUsd = round2(sale.finalPrice || 0);
      }
      if (saleDate > target.updatedAt) {
        target.updatedAt = saleDate;
      }
      registerIndices(existingIdx, normName, phoneDigits);
    } else {
      const idx = entries.length;
      entries.push({
        key: `cust-${normName}-${phoneDigits || idx}`,
        name: rawName,
        phone: sale.customerPhone?.trim() || undefined,
        city: sale.customerCity?.trim() || undefined,
        social: sale.customerSocial?.trim() || undefined,
        idDoc: sale.customerIdDoc?.trim() || undefined,
        purchaseCount: 1,
        totalSpentUsd: round2(sale.finalPrice || 0),
        lastPurchaseDate: saleDate,
        lastPurchaseInvoice: sale.invoiceNumber || sale.id,
        lastPurchaseSummary: saleSummary,
        lastPurchaseAmountUsd: round2(sale.finalPrice || 0),
        updatedAt: saleDate,
      });
      registerIndices(idx, normName, phoneDigits);
    }
  }

  return entries.sort(
    (a, b) =>
      b.purchaseCount - a.purchaseCount ||
      b.updatedAt.localeCompare(a.updatedAt) ||
      a.name.localeCompare(b.name),
  );
}

export function buildCustomerManagementDirectory(
  state: Pick<
    AppState,
    'sales' | 'customers' | 'receivables' | 'settledReceivables'
  >,
): CustomerManagementEntry[] {
  const entries: CustomerManagementEntry[] = [];
  const profileIdIndex = new Map<string, number>();
  const nameIndex = new Map<string, number>();
  const phoneIndex = new Map<string, number>();
  const saleIdToCustomerIndex = new Map<string, number>();

  const registerIndices = (
    idx: number,
    normName: string,
    phoneDigits: string,
    profile?: CustomerProfile,
  ) => {
    if (profile?.id && !profileIdIndex.has(profile.id)) {
      profileIdIndex.set(profile.id, idx);
    }
    if (normName && !nameIndex.has(normName)) {
      nameIndex.set(normName, idx);
    }
    if (phoneDigits.length >= 7 && !phoneIndex.has(phoneDigits)) {
      phoneIndex.set(phoneDigits, idx);
    }
    for (const alias of profile?.legacyAliases ?? []) {
      const normAlias = normalizeCustomerText(alias);
      if (normAlias && !nameIndex.has(normAlias)) {
        nameIndex.set(normAlias, idx);
      }
    }
    for (const legacyPhone of profile?.legacyPhones ?? []) {
      const digits = normalizePhoneDigits(legacyPhone);
      if (digits.length >= 7 && !phoneIndex.has(digits)) {
        phoneIndex.set(digits, idx);
      }
    }
  };

  const findExistingIndex = (
    normName: string,
    phoneDigits: string,
    profileId?: string,
  ): number => {
    if (profileId && profileIdIndex.has(profileId)) {
      return profileIdIndex.get(profileId)!;
    }
    if (normName && nameIndex.has(normName)) {
      return nameIndex.get(normName)!;
    }
    if (phoneDigits.length >= 7 && phoneIndex.has(phoneDigits)) {
      return phoneIndex.get(phoneDigits)!;
    }
    return -1;
  };

  // 1. Seed with explicit CustomerProfile records
  for (const profile of state.customers ?? []) {
    if (!profile || typeof profile !== 'object') continue;
    const cleanName = profile.name?.trim();
    if (!cleanName || isWalkInCustomerName(cleanName)) continue;

    const normName = normalizeCustomerText(cleanName);
    const phoneDigits = normalizePhoneDigits(profile.phone);
    const existingIdx = findExistingIndex(normName, phoneDigits, profile.id);

    if (existingIdx >= 0) {
      const target = entries[existingIdx];
      target.profileId = target.profileId || profile.id;
      target.name = target.name || cleanName;
      target.alias = target.alias || profile.alias?.trim() || undefined;
      target.phone = target.phone || profile.phone?.trim() || undefined;
      target.city = target.city || profile.city?.trim() || undefined;
      target.social = target.social || profile.social?.trim() || undefined;
      target.idDoc = target.idDoc || profile.idDoc?.trim() || undefined;
      target.notes = target.notes || profile.notes?.trim() || undefined;
      target.profileEditedAt =
        target.profileEditedAt || profile.profileEditedAt || undefined;
      target.createdAt = target.createdAt || profile.createdAt || undefined;
      target.knownNames = collectUniqueStrings(target.knownNames, cleanName);
      target.knownPhones = collectUniqueStrings(
        target.knownPhones,
        profile.phone,
      );
      if (profile.updatedAt > target.updatedAt) {
        target.updatedAt = profile.updatedAt;
      }
      if (profile.updatedAt > target.lastActivityDate) {
        target.lastActivityDate = profile.updatedAt;
      }
      registerIndices(existingIdx, normName, phoneDigits, profile);
      continue;
    }

    const idx = entries.length;
    const baseDate = profile.updatedAt || profile.createdAt || '';
    entries.push({
      key: profile.id || `cust-${normName}-${phoneDigits || idx}`,
      profileId: profile.id,
      name: cleanName,
      alias: profile.alias?.trim() || undefined,
      phone: profile.phone?.trim() || undefined,
      city: profile.city?.trim() || undefined,
      social: profile.social?.trim() || undefined,
      idDoc: profile.idDoc?.trim() || undefined,
      notes: profile.notes?.trim() || undefined,
      legacyAliases: profile.legacyAliases,
      legacyPhones: profile.legacyPhones,
      profileEditedAt: profile.profileEditedAt,
      createdAt: profile.createdAt,
      purchaseCount: 0,
      totalUnits: 0,
      totalSpentUsd: 0,
      avgTicketUsd: 0,
      updatedAt: baseDate,
      lastActivityDate: baseDate,
      pendingCxcUsd: 0,
      pendingCxcCount: 0,
      sales: [],
      activeReceivables: [],
      settledReceivables: [],
      knownNames: [cleanName, ...(profile.legacyAliases ?? [])].filter(Boolean),
      knownPhones: [profile.phone ?? '', ...(profile.legacyPhones ?? [])]
        .map((p) => p.trim())
        .filter(Boolean),
    });
    registerIndices(idx, normName, phoneDigits, profile);
  }

  // 2. Link sales oldest -> newest (preserving edited profile fields if newer)
  const orderedSales = [...(state.sales ?? [])].sort((a, b) =>
    getSaleEffectiveDate(a).localeCompare(getSaleEffectiveDate(b)),
  );

  for (const sale of orderedSales) {
    const rawName = (sale.customerName || sale.debtorName || '').trim();
    if (isWalkInCustomerName(rawName)) continue;

    const normName = normalizeCustomerText(rawName);
    const phoneDigits = normalizePhoneDigits(sale.customerPhone);
    let targetIdx = findExistingIndex(normName, phoneDigits);

    if (targetIdx < 0 && sale.voided) {
      // Do not create brand-new standalone entries solely from voided walk-in/error sales
      continue;
    }

    const saleDate = getSaleEffectiveDate(sale);
    const saleSummary = summarizeSaleItems(sale);
    const saleUnits = getSaleTotalUnits(sale);

    if (targetIdx < 0) {
      targetIdx = entries.length;
      entries.push({
        key: `cust-${normName}-${phoneDigits || targetIdx}`,
        name: rawName,
        phone: sale.customerPhone?.trim() || undefined,
        city: sale.customerCity?.trim() || undefined,
        social: sale.customerSocial?.trim() || undefined,
        idDoc: sale.customerIdDoc?.trim() || undefined,
        purchaseCount: 0,
        totalUnits: 0,
        totalSpentUsd: 0,
        avgTicketUsd: 0,
        updatedAt: saleDate,
        lastActivityDate: saleDate,
        pendingCxcUsd: 0,
        pendingCxcCount: 0,
        sales: [],
        activeReceivables: [],
        settledReceivables: [],
        knownNames: [rawName],
        knownPhones: sale.customerPhone?.trim()
          ? [sale.customerPhone.trim()]
          : [],
      });
    }

    const target = entries[targetIdx];
    target.sales.push(sale);
    saleIdToCustomerIndex.set(sale.id, targetIdx);
    target.knownNames = collectUniqueStrings(target.knownNames, rawName);
    target.knownPhones = collectUniqueStrings(
      target.knownPhones,
      sale.customerPhone,
    );

    if (!sale.voided) {
      target.purchaseCount += 1;
      target.totalUnits += saleUnits;
      target.totalSpentUsd = round2(
        target.totalSpentUsd + (sale.finalPrice || 0),
      );
      target.avgTicketUsd =
        target.purchaseCount > 0
          ? round2(target.totalSpentUsd / target.purchaseCount)
          : 0;

      const isProfileAuthoritative =
        Boolean(target.profileEditedAt) &&
        (!saleDate || saleDate <= (target.profileEditedAt ?? ''));

      if (!isProfileAuthoritative) {
        target.name = rawName;
        if (sale.customerPhone?.trim()) target.phone = sale.customerPhone.trim();
        if (sale.customerCity?.trim()) target.city = sale.customerCity.trim();
        if (sale.customerSocial?.trim())
          target.social = sale.customerSocial.trim();
        if (sale.customerIdDoc?.trim())
          target.idDoc = sale.customerIdDoc.trim();
      }

      if (!target.firstPurchaseDate || saleDate < target.firstPurchaseDate) {
        target.firstPurchaseDate = saleDate;
      }
      if (!target.lastPurchaseDate || saleDate >= target.lastPurchaseDate) {
        target.lastPurchaseDate = saleDate;
        target.lastPurchaseInvoice = sale.invoiceNumber || sale.id;
        target.lastPurchaseSummary = saleSummary;
        target.lastPurchaseAmountUsd = round2(sale.finalPrice || 0);
      }
      if (saleDate > target.updatedAt) {
        target.updatedAt = saleDate;
      }
      if (saleDate > target.lastActivityDate) {
        target.lastActivityDate = saleDate;
      }
    }

    registerIndices(targetIdx, normName, phoneDigits);
  }

  // 3. Link active and settled receivables (CxC) in read-only mode
  const attachReceivable = (rec: ReceivableItem, isActive: boolean) => {
    const rawDebtor = (rec.debtor || '').trim();
    if (isWalkInCustomerName(rawDebtor) && !rec.saleId) return;

    let targetIdx =
      rec.saleId && saleIdToCustomerIndex.has(rec.saleId)
        ? saleIdToCustomerIndex.get(rec.saleId)!
        : findExistingIndex(normalizeCustomerText(rawDebtor), '');

    if (targetIdx < 0) {
      if (isWalkInCustomerName(rawDebtor)) return;
      targetIdx = entries.length;
      const normName = normalizeCustomerText(rawDebtor);
      entries.push({
        key: `cust-${normName}-rec-${targetIdx}`,
        name: rawDebtor,
        purchaseCount: 0,
        totalUnits: 0,
        totalSpentUsd: 0,
        avgTicketUsd: 0,
        updatedAt: rec.createdAt || '',
        lastActivityDate: rec.createdAt || '',
        pendingCxcUsd: 0,
        pendingCxcCount: 0,
        sales: [],
        activeReceivables: [],
        settledReceivables: [],
        knownNames: [rawDebtor],
        knownPhones: [],
      });
      registerIndices(targetIdx, normName, '');
    }

    const target = entries[targetIdx];
    target.knownNames = collectUniqueStrings(target.knownNames, rawDebtor);
    if (isActive) {
      target.activeReceivables.push(rec);
      if ((rec.amount ?? 0) > 0) {
        target.pendingCxcUsd = round2(target.pendingCxcUsd + rec.amount);
        target.pendingCxcCount += 1;
      }
    } else {
      target.settledReceivables.push(rec);
    }

    const latestRecDate = rec.settledAt || rec.createdAt || '';
    if (latestRecDate > target.lastActivityDate) {
      target.lastActivityDate = latestRecDate;
    }
  };

  for (const rec of state.receivables ?? []) {
    attachReceivable(rec, true);
  }
  for (const rec of state.settledReceivables ?? []) {
    attachReceivable(rec, false);
  }

  // Sort each customer's sales & receivables newest first
  for (const entry of entries) {
    entry.sales.sort((a, b) => {
      const dA = a.saleDate || a.createdAt.slice(0, 10);
      const dB = b.saleDate || b.createdAt.slice(0, 10);
      return dB.localeCompare(dA) || b.createdAt.localeCompare(a.createdAt);
    });
    entry.activeReceivables.sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || ''),
    );
    entry.settledReceivables.sort((a, b) =>
      (b.settledAt || b.createdAt || '').localeCompare(
        a.settledAt || a.createdAt || '',
      ),
    );
  }

  return entries.sort(
    (a, b) =>
      b.pendingCxcUsd - a.pendingCxcUsd ||
      b.purchaseCount - a.purchaseCount ||
      b.lastActivityDate.localeCompare(a.lastActivityDate) ||
      a.name.localeCompare(b.name),
  );
}

export function searchCustomerDirectory(
  directory: CustomerHistorySummary[],
  query: string,
  limit = 8,
): CustomerHistorySummary[] {
  const normQuery = normalizeCustomerText(query);
  const digitQuery = normalizePhoneDigits(query);

  if (!normQuery && !digitQuery) {
    return directory.slice(0, limit);
  }

  return directory
    .filter((customer) => {
      const normName = normalizeCustomerText(customer.name);
      const normAlias = normalizeCustomerText(customer.alias);
      const normSocial = normalizeCustomerText(customer.social);
      const normIdDoc = normalizeCustomerText(customer.idDoc);
      const normCity = normalizeCustomerText(customer.city);
      const phoneDigits = normalizePhoneDigits(customer.phone);

      const textMatch =
        normQuery.length > 0 &&
        (normName.includes(normQuery) ||
          normAlias.includes(normQuery) ||
          normSocial.includes(normQuery) ||
          normIdDoc.includes(normQuery) ||
          normCity.includes(normQuery));

      const phoneMatch =
        digitQuery.length >= 2 && phoneDigits.includes(digitQuery);

      return textMatch || phoneMatch;
    })
    .slice(0, limit);
}

export function searchCustomerManagementDirectory(
  directory: CustomerManagementEntry[],
  query: string,
): CustomerManagementEntry[] {
  const normQuery = normalizeCustomerText(query);
  const digitQuery = normalizePhoneDigits(query);

  if (!normQuery && !digitQuery) {
    return directory;
  }

  return directory.filter((customer) => {
    const fields = [
      customer.name,
      customer.alias,
      customer.social,
      customer.idDoc,
      customer.city,
      customer.notes,
      ...customer.knownNames,
      ...customer.sales.map((s) => s.invoiceNumber ?? ''),
    ];

    const textMatch =
      normQuery.length > 0 &&
      fields.some((val) => normalizeCustomerText(val).includes(normQuery));

    const phoneMatch =
      digitQuery.length >= 2 &&
      [customer.phone ?? '', ...customer.knownPhones].some((p) =>
        normalizePhoneDigits(p).includes(digitQuery),
      );

    return textMatch || phoneMatch;
  });
}

export function evaluateCustomerStatus(
  directory: CustomerHistorySummary[],
  nameInput: string,
  phoneInput?: string,
): CustomerStatusEvaluation {
  const isWalkIn = isWalkInCustomerName(nameInput);
  const normName = isWalkIn ? '' : normalizeCustomerText(nameInput);
  const phoneDigits = normalizePhoneDigits(phoneInput);

  if (!normName && phoneDigits.length < 7) {
    return {
      status: 'anonymous',
      matchedCustomer: null,
      purchaseCount: 0,
      totalSpentUsd: 0,
    };
  }

  const matched =
    directory.find((customer) => {
      const cName = normalizeCustomerText(customer.name);
      const cAlias = normalizeCustomerText(customer.alias);
      const cPhone = normalizePhoneDigits(customer.phone);
      const legacyMatch = (customer.legacyAliases ?? []).some(
        (la) => normalizeCustomerText(la) === normName,
      );
      const nameMatches =
        Boolean(normName) &&
        (cName === normName ||
          (Boolean(cAlias) && cAlias === normName) ||
          legacyMatch);
      const phoneMatches =
        phoneDigits.length >= 7 && cPhone.length >= 7 && cPhone === phoneDigits;
      return nameMatches || phoneMatches;
    }) ?? null;

  if (matched && matched.purchaseCount > 0) {
    return {
      status: 'frequent',
      matchedCustomer: matched,
      purchaseCount: matched.purchaseCount,
      totalSpentUsd: matched.totalSpentUsd,
    };
  }

  return {
    status: 'new',
    matchedCustomer: matched,
    purchaseCount: 0,
    totalSpentUsd: 0,
  };
}

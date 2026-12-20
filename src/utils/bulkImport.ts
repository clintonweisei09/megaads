import { isValidEmailFormat, isValidIpAddress } from './accountLogic.ts';

export interface BulkImportCandidate {
  rowNumber: number;
  rawLine: string;
  username: string;
  gmailAddress: string;
  gmailPassword: string;
  megaEmail: string;
  megaPassword: string;
  associatedIp: string;
  error?: string;
}

export interface BulkImportResult {
  valid: BulkImportCandidate[];
  invalid: BulkImportCandidate[];
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function detectDelimiter(line: string): string {
  if (line.includes('\t')) return '\t';
  if (line.includes(',')) return ',';
  if (line.includes(';')) return ';';
  if (line.includes('|')) return '|';
  if (line.includes(':')) return ':';
  return ',';
}

function isHeaderRow(cells: string[]): boolean {
  if (cells.some((c) => c.includes('@'))) return false;
  const joined = cells.map(normalizeHeader).join(' ');
  return /email|gmail|address/.test(joined) && /password|pass|user|login/.test(joined);
}

function normalizeHeader(value: string): string {
  return value.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function getHeaderMap(headers: string[]) {
  const normalized = headers.map(normalizeHeader);
  const find = (aliases: string[]) => {
    const index = normalized.findIndex((header) => aliases.includes(header));
    return index >= 0 ? index : undefined;
  };
  const emailIndex = find(['email', 'emailaddress', 'emailid', 'accountemail', 'loginemail']);
  const passwordIndex = find(['password', 'pass', 'accountpassword', 'loginpassword']);
  const gmailAddress = find([
    'gmail',
    'gmailaddress',
    'gmailaccount',
    'googleaccount',
    'googleemail',
    'googleaddress',
  ]) ?? emailIndex;
  const megaEmail = find([
    'megaemail',
    'megapersonalsemail',
    'megapersonalsloginemail',
    'megapersonalsaccount',
    'portalemail',
    'siteemail',
  ]) ?? emailIndex ?? gmailAddress;

  return {
    username: find(['username', 'accountusername', 'user', 'accountname', 'loginname', 'handle']),
    gmailAddress,
    gmailPassword:
      find([
        'gmailpassword',
        'gmailpasswordappcredential',
        'gmailpass',
        'googlepassword',
        'googlepass',
        'apppassword',
      ]) ??
      passwordIndex,
    megaEmail,
    megaPassword:
      find([
        'megapassword',
        'megapass',
        'megapersonalspassword',
        'megapersonalsloginpassword',
        'portalpassword',
        'sitepassword',
      ]) ??
      passwordIndex,
    associatedIp: find(['ip', 'ipaddress', 'associatedip']),
  };
}

export function parseBulkAccountsText(
  text: string,
  options?: { defaultIp?: string; existingEmails?: string[]; requireGmail?: boolean },
): BulkImportResult {
  const requireGmail = options?.requireGmail !== false;
  const defaultIp =
    options?.defaultIp && isValidIpAddress(options.defaultIp)
      ? options.defaultIp.trim()
      : '198.51.100.10';
  const seenEmails = new Set(
    (options?.existingEmails ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean),
  );

  const rawLines = text.replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
  const firstLineCells = rawLines.length
    ? splitCsvLine(rawLines[0], detectDelimiter(rawLines[0]))
    : [];
  const hasHeader = firstLineCells.length > 0 && isHeaderRow(firstLineCells);
  const headerDelimiter = hasHeader ? detectDelimiter(rawLines[0]) : null;
  const headerMap = hasHeader ? getHeaderMap(firstLineCells) : null;

  const valid: BulkImportCandidate[] = [];
  const invalid: BulkImportCandidate[] = [];

  for (let idx = 0; idx < rawLines.length; idx += 1) {
    const line = rawLines[idx];
    const rowNumber = idx + 1;
    const delimiter = detectDelimiter(line);
    const cells = splitCsvLine(line, delimiter);
    const rowHeaderMap = headerDelimiter === delimiter ? headerMap : null;

    if (idx === 0 && hasHeader) {
      continue;
    }

    let username = '';
    let gmailAddress = '';
    let gmailPassword = '';
    let megaEmail = '';
    let megaPassword = '';
    let associatedIp = defaultIp;

    if (rowHeaderMap) {
      const read = (column: number | undefined) => (column === undefined ? '' : cells[column] || '');
      username = read(rowHeaderMap.username);
      gmailAddress = read(rowHeaderMap.gmailAddress);
      gmailPassword = read(rowHeaderMap.gmailPassword);
      megaEmail = read(rowHeaderMap.megaEmail);
      megaPassword = read(rowHeaderMap.megaPassword);
      associatedIp = read(rowHeaderMap.associatedIp) || defaultIp;
    } else if (cells.length === 2) {
      // email:password or email,password
      gmailAddress = cells[0];
      megaEmail = cells[0];
      gmailPassword = cells[1];
      megaPassword = cells[1];
      username = cells[0].split('@')[0] || '';
    } else if (cells.length === 3) {
      // username,email,password OR email,password,ip
      if (isValidEmailFormat(cells[0])) {
        gmailAddress = cells[0];
        megaEmail = cells[0];
        gmailPassword = cells[1];
        megaPassword = cells[1];
        associatedIp = cells[2] || defaultIp;
        username = cells[0].split('@')[0] || '';
      } else {
        username = cells[0];
        gmailAddress = cells[1];
        megaEmail = cells[1];
        gmailPassword = cells[2];
        megaPassword = cells[2];
      }
    } else if (cells.length === 4) {
      // username,email,password,ip OR gmail,gmailPw,megaEmail,megaPw
      if (isValidEmailFormat(cells[0]) && isValidEmailFormat(cells[2])) {
        gmailAddress = cells[0];
        gmailPassword = cells[1];
        megaEmail = cells[2];
        megaPassword = cells[3];
        username = megaEmail.split('@')[0] || '';
      } else {
        username = cells[0];
        gmailAddress = cells[1];
        megaEmail = cells[1];
        gmailPassword = cells[2];
        megaPassword = cells[2];
        associatedIp = cells[3] || defaultIp;
      }
    } else if (cells.length === 5) {
      // gmail,gmailPw,megaEmail,megaPw,ip
      if (isValidEmailFormat(cells[0])) {
        gmailAddress = cells[0];
        gmailPassword = cells[1];
        megaEmail = cells[2];
        megaPassword = cells[3];
        associatedIp = cells[4] || defaultIp;
        username = megaEmail.split('@')[0] || '';
      } else {
        username = cells[0];
        gmailAddress = cells[1];
        gmailPassword = cells[2];
        megaEmail = cells[3];
        megaPassword = cells[4];
      }
    } else if (cells.length >= 6) {
      // username,gmail,gmailPw,megaEmail,megaPw,ip
      username = cells[0];
      gmailAddress = cells[1];
      gmailPassword = cells[2];
      megaEmail = cells[3] || cells[1];
      megaPassword = cells[4] || cells[2];
      associatedIp = cells[5] || defaultIp;
    } else {
      invalid.push({
        rowNumber,
        rawLine: line,
        username: '',
        gmailAddress: '',
        gmailPassword: '',
        megaEmail: '',
        megaPassword: '',
        associatedIp: defaultIp,
        error: 'Expected at least email and password separated by comma, tab, pipe, or colon.',
      });
      continue;
    }

    const cleanGmail = gmailAddress.trim();
    const cleanMega = (megaEmail || gmailAddress).trim();
    const cleanGmailPw = gmailPassword.trim();
    const cleanMegaPw = (megaPassword || gmailPassword).trim();
    const cleanUser = (username.trim() || cleanMega.split('@')[0] || `account_${rowNumber}`).slice(0, 60);
    const cleanIp = associatedIp.trim() || defaultIp;

    let error: string | undefined;
    if (requireGmail && !isValidEmailFormat(cleanGmail)) {
      error = `Invalid Gmail address "${cleanGmail}".`;
    } else if (!isValidEmailFormat(cleanMega)) {
      error = `Invalid MegaPersonals email "${cleanMega}".`;
    } else if (requireGmail && cleanGmailPw.length < 6) {
      error = 'Password must be at least 6 characters.';
    } else if (cleanMegaPw.length < 6) {
      error = 'MegaPersonals password must be at least 6 characters.';
    } else if (!isValidIpAddress(cleanIp)) {
      error = `Invalid IP address "${cleanIp}".`;
    } else if (seenEmails.has(cleanMega.toLowerCase())) {
      error = `Duplicate email "${cleanMega}" (already exists or repeated).`;
    }

    const candidate: BulkImportCandidate = {
      rowNumber,
      rawLine: line,
      username: cleanUser,
      gmailAddress: cleanGmail,
      gmailPassword: cleanGmailPw,
      megaEmail: cleanMega,
      megaPassword: cleanMegaPw,
      associatedIp: cleanIp,
      error,
    };

    if (error) {
      invalid.push(candidate);
    } else {
      seenEmails.add(cleanMega.toLowerCase());
      valid.push(candidate);
    }
  }

  return { valid, invalid };
}

export function buildAccountsCsv(
  accounts: Array<{
    accountNumber: number;
    username: string;
    platform: string;
    gmailAddress: string;
    megaEmail: string;
    generatedToken: string;
    associatedIp: string;
    accountStatus: string;
    verificationStatus: string;
    createdAtMs: number;
  }>,
): string {
  const headers = [
    '#',
    'Username',
    'Platform',
    'Gmail Address',
    'MegaPersonals Email',
    'Unlimited Token',
    'IP Address',
    'Account Status',
    'Verification Status',
    'Created Date',
  ];
  const rows = accounts.map((acc) => [
    acc.accountNumber,
    acc.username,
    acc.platform,
    acc.gmailAddress,
    acc.megaEmail,
    acc.generatedToken,
    acc.associatedIp,
    acc.accountStatus,
    acc.verificationStatus,
    new Date(acc.createdAtMs).toISOString(),
  ]);
  return [headers, ...rows]
    .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n');
}

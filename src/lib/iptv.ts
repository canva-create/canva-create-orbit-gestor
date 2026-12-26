import { differenceInCalendarDays, format, parseISO } from "date-fns";

export function maskPhoneBR(v: string) {
  const raw = (v ?? "").trim();
  const hasPlus = raw.startsWith("+");
  const digits = raw.replace(/\D/g, "");
  if (!digits) return hasPlus ? "+" : "";

  // Formata a parte local BR: (DD) NNNNN-NNNN ou (DD) NNNN-NNNN
  const formatBRLocal = (d: string) => {
    const dd = d.slice(0, 2);
    const rest = d.slice(2);
    if (d.length <= 2) return `(${dd}`;
    if (rest.length <= 4) return `(${dd}) ${rest}`;
    if (rest.length <= 8) return `(${dd}) ${rest.slice(0, rest.length - 4)}-${rest.slice(-4)}`;
    return `(${dd}) ${rest.slice(0, 5)}-${rest.slice(5, 9)}`;
  };

  // Formato +1 (AAA) PPP-NNNN (EUA/Canadá)
  const formatUS = (d: string) => {
    if (d.length <= 3) return `+1 (${d}`;
    if (d.length <= 6) return `+1 (${d.slice(0, 3)}) ${d.slice(3)}`;
    return `+1 (${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6, 10)}`;
  };

  // Formato genérico +CC AAA AAA AAA (grupos de 3)
  const formatIntl = (cc: string, rest: string) => {
    const groups = rest.match(/.{1,3}/g) ?? [];
    return groups.length ? `+${cc} ${groups.join(" ")}` : `+${cc}`;
  };

  // Caso internacional: usuário digitou "+" ou passou de 11 dígitos.
  if (hasPlus || digits.length > 11) {
    if (digits.startsWith("55") && digits.length >= 12) {
      return `+55 ${formatBRLocal(digits.slice(2, 13))}`;
    }
    if (digits.startsWith("1") && (hasPlus || digits.length >= 11)) {
      return formatUS(digits.slice(1, 11));
    }
    // Detecta código do país (1 a 3 dígitos). Prioriza CC de 3 dígitos
    // quando sobrarem 9+ dígitos após o CC.
    let cc = digits.slice(0, 1);
    let rest = digits.slice(1);
    if (digits.length >= 12) { cc = digits.slice(0, 3); rest = digits.slice(3); }
    else if (digits.length >= 10) { cc = digits.slice(0, 2); rest = digits.slice(2); }
    return formatIntl(cc, rest.slice(0, 12));
  }

  return formatBRLocal(digits.slice(0, 11));
}

export function maskMAC(v: string) {
  const d = v.replace(/[^0-9a-zA-Z]/g, "").slice(0, 12).toUpperCase();
  return d.match(/.{1,2}/g)?.join(":") ?? "";
}

export function currencyBRL(v: number | string | null | undefined) {
  const n = typeof v === "string" ? Number(v) : v ?? 0;
  return (n ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function formatDateTimeBR(iso: string | Date | null | undefined) {
  if (!iso) return "-";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return format(d, "dd/MM/yyyy HH:mm:ss");
}

export function parseDateOnly(iso: string | Date | null | undefined): Date {
  if (!iso) return new Date();
  if (iso instanceof Date) {
    return new Date(iso.getFullYear(), iso.getMonth(), iso.getDate(), 0, 0, 0, 0);
  }
  const str = String(iso).trim();
  const m = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const [, y, mon, d] = m;
    return new Date(Number(y), Number(mon) - 1, Number(d), 0, 0, 0, 0);
  }
  const parsed = parseISO(str);
  if (!isNaN(parsed.getTime())) {
    return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 0, 0, 0, 0);
  }
  return new Date();
}

export function formatDateBR(iso: string | Date | null | undefined) {
  if (!iso) return "-";
  if (typeof iso === "string") {
    const str = iso.trim();
    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(str) || str.includes("T00:00:00");
    if (isDateOnly) {
      const m = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) {
        const [, y, mon, d] = m;
        return `${d.padStart(2, "0")}/${mon.padStart(2, "0")}/${y}`;
      }
    }
  }
  const d = parseDateOnly(iso);
  return format(d, "dd/MM/yyyy");
}

export function toISODate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function diasParaVencer(dataVenc: string | Date | null | undefined) {
  if (!dataVenc) return null;
  const target = parseDateOnly(dataVenc);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  return differenceInCalendarDays(target, today);
}

export function addDaysISO(iso: string | Date | null | undefined, days: number) {
  const base = iso ? parseDateOnly(iso) : new Date();
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

export function whatsappLink(phone: string) {
  const raw = (phone ?? "").trim();
  const digits = raw.replace(/\D/g, "");
  // Se tem "+" ou já veio com código de país (>11 dígitos), usa como está.
  const full = raw.startsWith("+") || digits.length > 11 ? digits : `55${digits}`;
  // Link padrão wa.me (abre no WhatsApp Web ou no app instalado).
  return `https://wa.me/${full}`;
}

/**
 * Converte um telefone para o formato E.164 aceito pelo WhatsApp (apenas dígitos, com código de país).
 * - Números começando com "+" ou com mais de 11 dígitos são tratados como já internacionais.
 * - Números BR (10 ou 11 dígitos) recebem o prefixo 55.
 * Retorna { digits, valid, reason } — quando inválido, `reason` explica o motivo.
 */
export function phoneToE164(phone: string): { digits: string; valid: boolean; reason?: string } {
  const raw = (phone ?? "").trim();
  if (!raw) return { digits: "", valid: false, reason: "Número não informado" };
  const digits = raw.replace(/\D/g, "");
  if (!digits) return { digits: "", valid: false, reason: "Número não contém dígitos" };

  // Internacional (usuário digitou "+" ou já veio com código do país)
  if (raw.startsWith("+") || digits.length > 11) {
    if (digits.length < 8) return { digits, valid: false, reason: "Número internacional muito curto" };
    if (digits.length > 15) return { digits, valid: false, reason: "Número internacional inválido (máx. 15 dígitos)" };
    return { digits, valid: true };
  }

  // Nacional BR: 10 (fixo) ou 11 (celular) dígitos → adiciona +55.
  if (digits.length === 10 || digits.length === 11) {
    return { digits: `55${digits}`, valid: true };
  }

  return {
    digits,
    valid: false,
    reason: digits.length < 10 ? "Número incompleto (mínimo 10 dígitos)" : "Formato de número inválido",
  };
}

export const STATUS_CLIENTE = [
  { value: "ativo", label: "ATIVO", color: "bg-emerald-500/20 text-emerald-400 border-emerald-500/40" },
  { value: "teste", label: "TESTE", color: "bg-yellow-500/20 text-yellow-400 border-yellow-500/40" },
  { value: "vencido", label: "VENCIDO", color: "bg-red-500/20 text-red-400 border-red-500/40" },
  { value: "cancelado", label: "CANCELADO", color: "bg-zinc-500/20 text-zinc-300 border-zinc-500/40" },
  { value: "suspenso", label: "SUSPENSO", color: "bg-blue-500/20 text-blue-400 border-blue-500/40" },
] as const;

export type StatusCliente = (typeof STATUS_CLIENTE)[number]["value"];

export function statusMeta(s: string) {
  return STATUS_CLIENTE.find((x) => x.value === s) ?? STATUS_CLIENTE[0];
}

export interface FaixaPrecoPlano {
  meses: number;
  labelPeriodo: string;
  min: number;
  max: number;
  sugestao: number;
  valoresRapidos: number[];
  isDiscrepante: (valor: number) => boolean;
  mensagemDiscrepancia?: (valor: number) => string;
}

/**
 * Retorna a faixa esperada de valores (R$) e sugestões para um dado número de dias.
 * - 1 mês (~30-31d): R$ 25 a R$ 35 (médio: 30)
 * - 2 meses (~60-62d): R$ 50 a R$ 70 (médio: 60)
 * - 3 meses (~90-93d): R$ 85 a R$ 110 (médio: 90)
 * - 6 meses (~180-186d): R$ 150 a R$ 190 (médio: 160)
 * - 12 meses (~365d): R$ 250 a R$ 350 (médio: 250)
 */
export function getFaixaPrecoEsperada(dias: number, baseMensalCliente?: number): FaixaPrecoPlano {
  const baseMensal = (baseMensalCliente && baseMensalCliente >= 20 && baseMensalCliente <= 40)
    ? baseMensalCliente
    : 30;

  if (dias <= 35) {
    // 1 Mês (~30 a 31 dias) -> 25 a 35 reais
    const min = 25;
    const max = 35;
    const sugestao = baseMensal;
    return {
      meses: 1,
      labelPeriodo: "1 mês (~30 dias)",
      min,
      max,
      sugestao,
      valoresRapidos: [25, 30, 35],
      isDiscrepante: (val: number) => val > 0 && (val < min || val > max),
      mensagemDiscrepancia: (val: number) =>
        `Para 1 mês (${dias} dias), o valor esperado fica entre ${currencyBRL(min)} e ${currencyBRL(max)}. Valor digitado: ${currencyBRL(val)}.`,
    };
  } else if (dias <= 70) {
    // 2 Meses (~60 a 62 dias) -> 50 a 70 reais
    const min = 50;
    const max = 70;
    const sugestao = Math.min(max, Math.max(min, baseMensal * 2));
    return {
      meses: 2,
      labelPeriodo: "2 meses (~60 dias)",
      min,
      max,
      sugestao,
      valoresRapidos: [50, 60, 70],
      isDiscrepante: (val: number) => val > 0 && (val < min || val > max),
      mensagemDiscrepancia: (val: number) =>
        `Para 2 meses (${dias} dias), o valor esperado fica entre ${currencyBRL(min)} e ${currencyBRL(max)}. Valor digitado: ${currencyBRL(val)}.`,
    };
  } else if (dias <= 110) {
    // 3 Meses (~90 a 93 dias) -> 85 a 110 reais
    const min = 85;
    const max = 110;
    const sugestao = 90;
    return {
      meses: 3,
      labelPeriodo: "3 meses (Trimestral)",
      min,
      max,
      sugestao,
      valoresRapidos: [85, 90, 100],
      isDiscrepante: (val: number) => val > 0 && (val < min || val > max),
      mensagemDiscrepancia: (val: number) =>
        `Para 3 meses (${dias} dias), o valor esperado fica entre ${currencyBRL(min)} e ${currencyBRL(max)}. Valor digitado: ${currencyBRL(val)}.`,
    };
  } else if (dias <= 210) {
    // 6 Meses (~180 a 186 dias) -> 150 a 190 reais
    const min = 150;
    const max = 190;
    const sugestao = 160;
    return {
      meses: 6,
      labelPeriodo: "6 meses (Semestral)",
      min,
      max,
      sugestao,
      valoresRapidos: [150, 160, 180],
      isDiscrepante: (val: number) => val > 0 && (val < min || val > max),
      mensagemDiscrepancia: (val: number) =>
        `Para 6 meses (${dias} dias), o valor esperado fica entre ${currencyBRL(min)} e ${currencyBRL(max)}. Valor digitado: ${currencyBRL(val)}.`,
    };
  } else if (dias <= 400) {
    // 12 Meses (~365 dias) -> 250 a 350 reais
    const min = 250;
    const max = 350;
    const sugestao = 250;
    return {
      meses: 12,
      labelPeriodo: "12 meses (Anual)",
      min,
      max,
      sugestao,
      valoresRapidos: [250, 280, 300],
      isDiscrepante: (val: number) => val > 0 && (val < min || val > max),
      mensagemDiscrepancia: (val: number) =>
        `Para 12 meses / Anual (${dias} dias), o valor esperado fica entre ${currencyBRL(min)} e ${currencyBRL(max)}. Valor digitado: ${currencyBRL(val)}.`,
    };
  } else {
    // Personalizado
    const meses = Math.max(1, Math.round(dias / 30));
    const min = Math.round(meses * 22);
    const max = Math.round(meses * 38);
    const sugestao = Math.round(meses * 25);
    return {
      meses,
      labelPeriodo: `${meses} meses (${dias} dias)`,
      min,
      max,
      sugestao,
      valoresRapidos: [min, sugestao, max],
      isDiscrepante: (val: number) => val > 0 && (val < min || val > max),
      mensagemDiscrepancia: (val: number) =>
        `Para ${meses} meses (${dias} dias), o valor esperado fica entre ${currencyBRL(min)} e ${currencyBRL(max)}. Valor digitado: ${currencyBRL(val)}.`,
    };
  }
}

export function isClienteAtivo(c: any): boolean {
  if (!c || c.deleted_at) return false;
  if (c.status === "cancelado" || c.status === "suspenso") return false;
  const d = diasParaVencer(c.data_vencimento);
  return (d === null && c.status !== "vencido") || (d !== null && d >= 0);
}

export function isClienteVencido(c: any): boolean {
  if (!c || c.deleted_at) return false;
  const d = diasParaVencer(c.data_vencimento);
  return (d !== null && d < 0) || (c.status === "vencido" && (d === null || d < 0));
}

export function normalizeSearchText(v: any): string {
  return String(v ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function matchesClienteSearch(c: any, query: string): boolean {
  const normQ = normalizeSearchText(query).trim();
  if (!normQ) return true;
  const tokens = normQ.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  const phoneDigits = String(c?.telefone ?? "").replace(/\D/g, "");
  const phoneFormatted = c?.telefone ? maskPhoneBR(String(c.telefone)) : "";
  const macCompact = String(c?.mac ?? "").replace(/[^a-zA-Z0-9]/g, "");
  const haystack = normalizeSearchText(
    [
      c?.nome,
      c?.codigo_cliente,
      c?.telefone,
      phoneDigits,
      phoneFormatted,
      c?.mac,
      macCompact,
      c?.device,
      c?.aplicativo,
      c?.observacao,
      c?.servidor?.nome,
    ]
      .filter(Boolean)
      .join(" "),
  );

  if (tokens.every((t) => haystack.includes(t))) return true;

  // Permite buscar telefone digitado parcialmente com ou sem máscara (ex.: "(11) 97372")
  if (/^[\d\s()+-]+$/.test(normQ)) {
    const queryDigits = normQ.replace(/\D/g, "");
    if (queryDigits.length >= 3 && phoneDigits.includes(queryDigits)) {
      return true;
    }
  }

  return false;
}

export function sortClientesVencidos(a: any, b: any): number {
  const da = diasParaVencer(a?.data_vencimento);
  const db = diasParaVencer(b?.data_vencimento);
  const aNeg = da !== null && da < 0;
  const bNeg = db !== null && db < 0;
  if (aNeg && bNeg) {
    // 1 dia vencido (-1), 2 dias (-2), 3 dias (-3), ..., até o mais antigo
    const diff = db! - da!;
    if (diff !== 0) return diff;
  } else if (aNeg !== bNeg) {
    return aNeg ? -1 : 1;
  }
  return String(a?.nome ?? "").localeCompare(String(b?.nome ?? ""), "pt-BR", { sensitivity: "base" });
}

export type ClienteDestino = {
  area: "clientes" | "vencidos";
  to: "/clientes" | "/vencidos";
  label: string;
  subTab?: "vencidos" | "excluidos";
  filtro?: string;
  badgeClass: string;
};

export function getClienteDestino(c: any): ClienteDestino {
  if (c?.deleted_at) {
    return {
      area: "vencidos",
      to: "/vencidos",
      subTab: "excluidos",
      label: "Excluídos",
      badgeClass: "bg-orange-500/15 text-orange-400 border-orange-500/30",
    };
  }
  const d = diasParaVencer(c?.data_vencimento);
  if (isClienteVencido(c)) {
    const label =
      d === -1
        ? "Vencido há 1 dia"
        : d === -2
        ? "Vencido há 2 dias"
        : d !== null && d < 0
        ? `Vencido há ${Math.abs(d)} dias`
        : "Clientes Vencidos";
    return {
      area: "vencidos",
      to: "/vencidos",
      subTab: "vencidos",
      label,
      badgeClass: "bg-red-500/15 text-red-400 border-red-500/30",
    };
  }
  if (c?.status === "cancelado") {
    return {
      area: "clientes",
      to: "/clientes",
      filtro: "cancelado",
      label: "Cancelados",
      badgeClass: "bg-zinc-500/15 text-zinc-300 border-zinc-500/30",
    };
  }
  if (c?.status === "suspenso") {
    return {
      area: "clientes",
      to: "/clientes",
      filtro: "suspenso",
      label: "Suspensos",
      badgeClass: "bg-blue-500/15 text-blue-400 border-blue-500/30",
    };
  }
  const label =
    d === 0
      ? "Vence Hoje"
      : d === 1
      ? "Vence Amanhã"
      : d === 2
      ? "Vence em 2 dias"
      : "Clientes Ativos";
  return {
    area: "clientes",
    to: "/clientes",
    filtro: "todos",
    label,
    badgeClass: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  };
}

export type ValidadeMeta = {
  dias: number | null;
  dataFormatada: string;
  validadeLabel: string;
  validadeCurta: string;
  validadeCopia: string;
  tone: "expired" | "today" | "soon" | "active" | "none";
  boxClass: string;
  dateTextClass: string;
  pillClass: string;
  accentBorderClass: string;
};

export function getValidadeMeta(dataVenc: string | Date | null | undefined): ValidadeMeta {
  const dias = diasParaVencer(dataVenc);
  const dataFormatada = formatDateBR(dataVenc);

  if (dias === null) {
    return {
      dias: null,
      dataFormatada,
      validadeLabel: "Sem vencimento",
      validadeCurta: "-",
      validadeCopia: "Sem vencimento",
      tone: "none",
      boxClass: "border-border/60 bg-muted/30",
      dateTextClass: "text-muted-foreground",
      pillClass: "border-border/60 bg-muted/50 text-muted-foreground",
      accentBorderClass: "border-l-border",
    };
  }

  if (dias < 0) {
    const abs = Math.abs(dias);
    const diaPalavra = abs === 1 ? "dia" : "dias";
    return {
      dias,
      dataFormatada,
      validadeLabel: `Vencido há ${abs} ${diaPalavra}`,
      validadeCurta: `${abs}d vencido`,
      validadeCopia: `Vencido há ${abs} ${diaPalavra}`,
      tone: "expired",
      boxClass: "border-red-500/50 bg-red-500/10",
      dateTextClass: "text-red-500 dark:text-red-300",
      pillClass: "border-red-500/50 bg-red-500/20 text-red-500 dark:text-red-300",
      accentBorderClass: "border-l-red-500",
    };
  }

  if (dias === 0) {
    return {
      dias,
      dataFormatada,
      validadeLabel: "Vence hoje",
      validadeCurta: "HOJE",
      validadeCopia: "Vence hoje",
      tone: "today",
      boxClass: "border-amber-500/60 bg-amber-500/15",
      dateTextClass: "text-amber-600 dark:text-amber-300",
      pillClass: "border-amber-500/60 bg-amber-500/20 text-amber-600 dark:text-amber-300",
      accentBorderClass: "border-l-amber-500",
    };
  }

  if (dias <= 3) {
    const diaPalavra = dias === 1 ? "dia" : "dias";
    return {
      dias,
      dataFormatada,
      validadeLabel: dias === 1 ? "Falta 1 dia (amanhã)" : `Faltam ${dias} ${diaPalavra}`,
      validadeCurta: `${dias}d`,
      validadeCopia: `${dias} ${diaPalavra}`,
      tone: "soon",
      boxClass: "border-orange-500/55 bg-orange-500/10",
      dateTextClass: "text-orange-500 dark:text-orange-300",
      pillClass: "border-orange-500/50 bg-orange-500/20 text-orange-500 dark:text-orange-300",
      accentBorderClass: "border-l-orange-500",
    };
  }

  return {
    dias,
    dataFormatada,
    validadeLabel: `Faltam ${dias} dias`,
    validadeCurta: `${dias}d`,
    validadeCopia: `${dias} dias`,
    tone: "active",
    boxClass: "border-emerald-500/45 bg-emerald-500/10",
    dateTextClass: "text-emerald-600 dark:text-emerald-300",
    pillClass: "border-emerald-500/45 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
    accentBorderClass: "border-l-emerald-500",
  };
}

const ORDINAIS_MAP: Record<string, number> = {
  "1": 1, "01": 1, um: 1, primeiro: 1, primeira: 1, i: 1,
  "2": 2, "02": 2, dois: 2, duas: 2, segundo: 2, segunda: 2, ii: 2,
  "3": 3, "03": 3, tres: 3, terceiro: 3, terceira: 3, iii: 3,
  "4": 4, "04": 4, quatro: 4, quarto: 4, quarta: 4, iv: 4,
  "5": 5, "05": 5, cinco: 5, quinto: 5, quinta: 5, v: 5,
  "6": 6, "06": 6, seis: 6, sexto: 6, sexta: 6, vi: 6,
  "7": 7, "07": 7, sete: 7, setimo: 7, setima: 7, vii: 7,
  "8": 8, "08": 8, oito: 8, oitavo: 8, oitava: 8, viii: 8,
  "9": 9, "09": 9, nove: 9, nono: 9, nona: 9, ix: 9,
  "10": 10, dez: 10, decimo: 10, decima: 10, x: 10,
};

/**
 * Extrai a raiz base do nome do cliente, isolando numerais ou ordinais no final
 * (ex.: "João Silva 1", "João Silva - Tela 2", "João Silva 2ª Conta").
 */
export function extrairNomeBaseCliente(nome: string): {
  base: string;
  sufixo: string;
  ordinalNum: number | null;
} {
  if (!nome) return { base: "", sufixo: "", ordinalNum: null };
  const trimmed = nome.trim();

  const regex =
    /[\s\-_/(\[]*(?:(?:tela|conta|conex[aã]o|ponto|tv)\s*)?(\b(?:[0-9]{1,2}|um|dois|duas|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|primeir[oa]|segund[oa]|terceir[oa]|quart[oa]|quint[oa]|sext[oa]|s[eé]tim[oa]|oitav[oa]|non[oa]|d[eé]cim[oa])\b|\b(?:iii|viii|vii|vi|iv|ix|ii|i|v|x)\b)[ªº°]?(?:\s*(?:tela|conta|conex[aã]o|ponto|tv))?[\s\-)\]]*$/i;

  const match = trimmed.match(regex);
  if (match && match.index !== undefined) {
    const rawMatch = normalizeSearchText(match[1]);
    const base = trimmed.slice(0, match.index).trim().replace(/[\s\-_/(\[]+$/, "").trim();
    if (base.length >= 2) {
      const ordinalNum =
        ORDINAIS_MAP[rawMatch] ?? (/^\d+$/.test(rawMatch) ? Number(rawMatch) : null);
      return {
        base,
        sufixo: match[0].trim().replace(/^[(\[\-_/]+|[)\]]+$/g, "").trim(),
        ordinalNum,
      };
    }
  }

  return { base: trimmed, sufixo: "", ordinalNum: null };
}

export function cleanPhoneForLinking(p: any): string {
  const digits = String(p ?? "").replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length >= 12) {
    return digits.slice(2);
  }
  return digits;
}

function getNormBaseNome(nome: any): string {
  const { base } = extrairNomeBaseCliente(String(nome ?? ""));
  return normalizeSearchText(base).trim();
}

function buildPhonesByBaseMap(pool: any[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const item of pool) {
    const phone = cleanPhoneForLinking(item?.telefone || item?.celular || item?.whatsapp);
    const normBase = getNormBaseNome(item?.nome);
    if (phone.length >= 8 && normBase.length >= 2) {
      let set = map.get(normBase);
      if (!set) {
        set = new Set<string>();
        map.set(normBase, set);
      }
      set.add(phone);
    }
  }
  return map;
}

function getClienteGroupKey(c: any, phonesByBase: Map<string, Set<string>>): string {
  const bucket = c?.deleted_at ? "deleted" : "active";
  const phone = cleanPhoneForLinking(c?.telefone || c?.celular || c?.whatsapp);
  const normBase = getNormBaseNome(c?.nome);

  if (phone.length >= 8) {
    return `${bucket}:tel:${phone}`;
  }
  if (normBase.length >= 2) {
    const phones = phonesByBase.get(normBase);
    if (phones && phones.size === 1) {
      const onlyPhone = Array.from(phones)[0];
      return `${bucket}:tel:${onlyPhone}`;
    }
    return `${bucket}:nome:${normBase}`;
  }
  return `${bucket}:id:${c?.id ?? ""}`;
}

/**
 * Ordena clientes/contas por data de vencimento em ordem crescente (do menor para o maior).
 * Cadastros não excluídos vêm antes de excluídos e registros sem data vão ao final.
 */
export function compareVencimentoAsc(a: any, b: any): number {
  const aDel = a?.deleted_at ? 1 : 0;
  const bDel = b?.deleted_at ? 1 : 0;
  if (aDel !== bDel) return aDel - bDel;

  const aHas = Boolean(a?.data_vencimento);
  const bHas = Boolean(b?.data_vencimento);
  if (aHas !== bHas) return aHas ? -1 : 1;
  if (aHas && bHas) {
    const ta = parseDateOnly(a.data_vencimento).getTime();
    const tb = parseDateOnly(b.data_vencimento).getTime();
    if (ta !== tb) return ta - tb;
  }

  const ordA = extrairNomeBaseCliente(String(a?.nome ?? "")).ordinalNum ?? 999;
  const ordB = extrairNomeBaseCliente(String(b?.nome ?? "")).ordinalNum ?? 999;
  if (ordA !== ordB) return ordA - ordB;

  return String(a?.nome ?? "").localeCompare(String(b?.nome ?? ""), "pt-BR", {
    numeric: true,
    sensitivity: "base",
  });
}

function buildDeduplicatedPool(pool: any[], extra?: any): any[] {
  const seen = new Set<string>();
  const out: any[] = [];
  for (const item of pool) {
    if (item?.id && !seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  if (extra && (!extra.id || !seen.has(extra.id))) {
    out.push(extra);
  }
  return out;
}

/**
 * Localiza TODAS as contas cadastradas do cliente (ativos, vencidos, cancelados/suspensos,
 * incluindo 2ª, 3ª, 4ª conta), ordenadas do menor para o maior vencimento.
 */
export function encontrarTodasContasCliente(cliente: any, allClientes: any[]): any[] {
  if (!cliente) return [];
  const pool = buildDeduplicatedPool(Array.isArray(allClientes) ? allClientes : [], cliente);
  const phonesByBase = buildPhonesByBaseMap(pool);
  const targetKey = getClienteGroupKey(cliente, phonesByBase);

  const contas = pool.filter((item) => getClienteGroupKey(item, phonesByBase) === targetKey);
  if (contas.length === 0) return [cliente];
  return contas.sort(compareVencimentoAsc);
}

export type SearchScopeHint = "todos" | "ativos" | "vencidos" | "excluidos";

export type ClienteSearchAccount = {
  cliente: any;
  destino: ClienteDestino;
};

export type ClienteSearchGroup = {
  key: string;
  displayNome: string;
  primaryCliente: any;
  destino: ClienteDestino;
  contas: ClienteSearchAccount[];
};

export function resolverDestinoClienteGrupo(
  primaryCliente: any,
  contas: any[],
  scopeHint?: SearchScopeHint
): ClienteDestino {
  const lista = contas.length > 0 ? contas : [primaryCliente];
  const nonDeleted = lista.filter((c) => !c?.deleted_at);

  if (scopeHint === "excluidos" || nonDeleted.length === 0) {
    const alvo = lista.find((c) => !!c?.deleted_at) ?? primaryCliente;
    return getClienteDestino(alvo);
  }

  if (scopeHint === "vencidos") {
    const alvo = nonDeleted.find(isClienteVencido) ?? primaryCliente;
    return getClienteDestino(alvo);
  }

  const ativas = nonDeleted.filter(isClienteAtivo);
  if (scopeHint === "ativos" || ativas.length > 0) {
    const hasMixed = nonDeleted.some((c) => !isClienteAtivo(c));
    const alvo = ativas[0] ?? nonDeleted[0];
    const baseDest = getClienteDestino(alvo);
    if (hasMixed) {
      return {
        ...baseDest,
        area: "clientes",
        to: "/clientes",
        filtro: "todos_cadastros",
        label: "Ativos e Vencidos",
      };
    }
    return baseDest;
  }

  const outros = nonDeleted.find((c) => c?.status === "cancelado" || c?.status === "suspenso");
  if (outros) {
    const baseDest = getClienteDestino(outros);
    if (nonDeleted.length > 1) {
      return {
        ...baseDest,
        area: "clientes",
        to: "/clientes",
        filtro: "todos_cadastros",
      };
    }
    return baseDest;
  }

  return getClienteDestino(nonDeleted[0] ?? primaryCliente);
}

/**
 * Agrupa resultados de pesquisa por cliente (eliminando nomes repetidos em múltiplos
 * registros), anexa todas as contas vinculadas e ordena tanto as contas quanto os grupos
 * pelo vencimento crescente (do menor para o maior).
 */
export function agruparClientesPesquisa(
  matchedClients: any[],
  allClientesPool: any[],
  scopeHint: SearchScopeHint = "todos"
): ClienteSearchGroup[] {
  const pool = buildDeduplicatedPool(allClientesPool);
  const phonesByBase = buildPhonesByBaseMap(pool.length > 0 ? pool : matchedClients);

  const groupedMatches = new Map<string, any[]>();
  for (const c of matchedClients) {
    if (!c) continue;
    const key = getClienteGroupKey(c, phonesByBase);
    const list = groupedMatches.get(key);
    if (list) list.push(c);
    else groupedMatches.set(key, [c]);
  }

  const groups: ClienteSearchGroup[] = [];
  for (const [key, matches] of groupedMatches.entries()) {
    const sortedMatches = [...matches].sort(compareVencimentoAsc);
    const rep = sortedMatches[0];

    const linkedPool = pool.length > 0 ? pool : sortedMatches;
    const contasRaw = linkedPool
      .filter((item) => getClienteGroupKey(item, phonesByBase) === key)
      .sort(compareVencimentoAsc);
    const finalContasRaw = contasRaw.length > 0 ? contasRaw : sortedMatches;

    const primaryCliente = finalContasRaw[0];
    const basesUnicas = new Set(finalContasRaw.map((item) => getNormBaseNome(item?.nome)).filter(Boolean));
    const rawBase = extrairNomeBaseCliente(String(primaryCliente?.nome ?? "")).base;
    const displayNome =
      basesUnicas.size === 1 && rawBase.length >= 2
        ? rawBase
        : String(rep?.nome ?? primaryCliente?.nome ?? "").trim();

    groups.push({
      key,
      displayNome: displayNome || String(primaryCliente?.nome ?? ""),
      primaryCliente,
      destino: resolverDestinoClienteGrupo(primaryCliente, finalContasRaw, scopeHint),
      contas: finalContasRaw.map((cliente) => ({
        cliente,
        destino: getClienteDestino(cliente),
      })),
    });
  }

  return groups.sort((a, b) => compareVencimentoAsc(a.primaryCliente, b.primaryCliente));
}

/**
 * Pontua relevância de um cliente para o texto buscado (ex.: "Joanilson Lopes 22"
 * pontua "Joanilson Lopes 22°" acima de "Joanilson Lopes 220°"), empatando termos
 * genéricos no mesmo nível para preservar a ordenação por vencimento.
 */
export function getClienteSearchRelevance(c: any, query: string): number {
  const normQ = normalizeSearchText(query).trim();
  if (!normQ) return 0;
  const normNome = normalizeSearchText(c?.nome).trim();
  if (!normNome) return 0;
  if (normNome === normQ) return 3;

  const tokens = normQ.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 0;

  const words = normNome.split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.every((t) => words.includes(t))) return 2;

  return normNome.includes(normQ) ? 1 : 0;
}

/**
 * Coloca a conta selecionada (ou a correspondência exata buscada quando não há seleção)
 * na 1ª posição e ordena as demais em ordem crescente de vencimento (do mais antigo
 * vencido ao mais atual presente).
 */
export function compareComSelecionadoPrimeiro(
  a: any,
  b: any,
  selectedId?: string | null,
  query?: string
): number {
  if (selectedId) {
    const aSel = a?.id === selectedId;
    const bSel = b?.id === selectedId;
    if (aSel !== bSel) return aSel ? -1 : 1;
  } else if (query && query.trim().length > 0) {
    const ra = getClienteSearchRelevance(a, query);
    const rb = getClienteSearchRelevance(b, query);
    if (ra !== rb) return rb - ra;
  }
  return compareVencimentoAsc(a, b);
}
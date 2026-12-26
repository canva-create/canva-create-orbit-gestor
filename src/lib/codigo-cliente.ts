import { cleanPhoneForLinking, extrairNomeBaseCliente, normalizeSearchText } from "./iptv";

const LETRAS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const DIGITOS = "0123456789";

export const CODIGO_CLIENTE_REGEX = /^[A-Z][0-9][A-Z][0-9][A-Z][0-9]$/;

function randomInt(max: number): number {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] % max;
  }
  return Math.floor(Math.random() * max);
}

/** Normaliza um código existente (trim + uppercase) ou retorna string vazia. */
export function normalizarCodigoCliente(valor?: string | null): string {
  return String(valor ?? "").trim().toUpperCase();
}

/**
 * Gera um código único de 6 caracteres alternados: Letra maiúscula + Número
 * (ex.: A1B2C3), garantindo que não colida com nenhum código já existente.
 */
export function gerarCodigoClienteUnico(codigosExistentes: Set<string>): string {
  for (let i = 0; i < 500; i++) {
    const code =
      LETRAS[randomInt(LETRAS.length)] +
      DIGITOS[randomInt(DIGITOS.length)] +
      LETRAS[randomInt(LETRAS.length)] +
      DIGITOS[randomInt(DIGITOS.length)] +
      LETRAS[randomInt(LETRAS.length)] +
      DIGITOS[randomInt(DIGITOS.length)];
    if (!codigosExistentes.has(code)) {
      codigosExistentes.add(code);
      return code;
    }
  }
  throw new Error("Não foi possível gerar um código de cliente único.");
}

function getNormBase(nome: any): string {
  const { base } = extrairNomeBaseCliente(String(nome ?? ""));
  return normalizeSearchText(base).trim();
}

function buildPhonesByBase(pool: any[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const item of pool) {
    const phone = cleanPhoneForLinking(item?.telefone || item?.celular || item?.whatsapp);
    const normBase = getNormBase(item?.nome);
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

/**
 * Chave de identidade do cliente independente de deleted_at:
 * - Mesmo telefone (>= 8 dígitos, sem DDI 55) → mesmo cliente.
 * - Sem telefone, mas nome base mapeado para exatamente 1 telefone → mesmo cliente.
 * - Sem telefone e sem conflito de nome base → agrupa por nome base.
 * - Caso contrário → conta isolada (id).
 */
export function getChaveIdentidadeCliente(
  cliente: any,
  phonesByBase: Map<string, Set<string>>,
  fallbackId?: string
): string {
  const phone = cleanPhoneForLinking(cliente?.telefone || cliente?.celular || cliente?.whatsapp);
  const normBase = getNormBase(cliente?.nome);

  if (phone.length >= 8) {
    return `tel:${phone}`;
  }
  if (normBase.length >= 2) {
    const phones = phonesByBase.get(normBase);
    if (phones && phones.size === 1) {
      return `tel:${Array.from(phones)[0]}`;
    }
    return `nome:${normBase}`;
  }
  return `id:${cliente?.id ?? fallbackId ?? ""}`;
}

/**
 * Resolve o código do cliente para uma conta (nova ou existente):
 * reaproveita o código de qualquer outra conta vinculada ao mesmo cliente
 * (incluindo contas excluídas/restauradas); caso não exista, gera um novo código único.
 */
export function resolverCodigoCliente(
  clienteAlvo: any,
  todosClientes: any[] = [],
  codigosExtras?: Set<string>
): string {
  const existenteAlvo = normalizarCodigoCliente(clienteAlvo?.codigo_cliente);
  if (existenteAlvo) return existenteAlvo;

  const codigosUsados = new Set<string>();
  if (codigosExtras) {
    codigosExtras.forEach((c) => {
      const n = normalizarCodigoCliente(c);
      if (n) codigosUsados.add(n);
    });
  }

  const pool = [...todosClientes];
  for (const item of pool) {
    const cod = normalizarCodigoCliente(item?.codigo_cliente);
    if (cod) codigosUsados.add(cod);
  }

  const phonesByBase = buildPhonesByBase(
    clienteAlvo ? [...pool, clienteAlvo] : pool
  );
  const chaveAlvo = getChaveIdentidadeCliente(clienteAlvo, phonesByBase, "__novo__");

  if (!chaveAlvo.startsWith("id:__novo__")) {
    for (const item of pool) {
      const cod = normalizarCodigoCliente(item?.codigo_cliente);
      if (!cod) continue;
      if (getChaveIdentidadeCliente(item, phonesByBase) === chaveAlvo) {
        return cod;
      }
    }
  }

  return gerarCodigoClienteUnico(codigosUsados);
}

/**
 * Atribui codigos de cliente em lote (ex.: importação de planilha),
 * reaproveitando códigos já cadastrados e mantendo o mesmo código para
 * contas do mesmo cliente dentro do próprio lote importado.
 */
export function atribuirCodigosEmLote<T extends { nome?: any; telefone?: any; codigo_cliente?: any }>(
  novosRegistros: T[],
  clientesExistentes: any[] = []
): string[] {
  const codigosUsados = new Set<string>();
  const codigoPorChave = new Map<string, string>();
  const pool = [...clientesExistentes, ...novosRegistros];
  const phonesByBase = buildPhonesByBase(pool);

  for (const item of clientesExistentes) {
    const cod = normalizarCodigoCliente(item?.codigo_cliente);
    if (!cod) continue;
    codigosUsados.add(cod);
    const chave = getChaveIdentidadeCliente(item, phonesByBase);
    if (!codigoPorChave.has(chave)) {
      codigoPorChave.set(chave, cod);
    }
  }

  return novosRegistros.map((reg, idx) => {
    const codInformado = normalizarCodigoCliente(reg?.codigo_cliente);
    if (codInformado) {
      codigosUsados.add(codInformado);
      const chave = getChaveIdentidadeCliente(reg, phonesByBase, `batch_${idx}`);
      if (!codigoPorChave.has(chave)) codigoPorChave.set(chave, codInformado);
      return codInformado;
    }

    const chave = getChaveIdentidadeCliente(reg, phonesByBase, `batch_${idx}`);
    const existente = codigoPorChave.get(chave);
    if (existente) return existente;

    const novo = gerarCodigoClienteUnico(codigosUsados);
    codigoPorChave.set(chave, novo);
    return novo;
  });
}

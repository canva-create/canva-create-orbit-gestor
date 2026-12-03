import { supabase } from "@/integrations/supabase/client";
import { currencyBRL } from "@/lib/iptv";

export type Funcionario = {
  id: string;
  nome: string;
  cargo: string | null;
  data_admissao: string | null;
  salario_fixo: number;
  diaria_minima: number;
  percentual: number;
  base_calculo: "faturamento" | "lucro";
  ativo: boolean;
};

export async function fetchFuncionarios() {
  const { data, error } = await supabase
    .from("funcionarios")
    .select("*")
    .order("nome", { ascending: true });
  if (error) throw error;
  return (data ?? []) as unknown as Funcionario[];
}

/**
 * Funções de busca completa sem limitação de linhas (paginação por chunks de 1000)
 * para garantir que 100% dos registros históricos sejam computados sem cortes.
 */
async function fetchAllRenovacoes() {
  const PAGE = 1000;
  let from = 0;
  const all: any[] = [];
  while (true) {
    const { data, error } = await supabase
      .from("historico_renovacoes")
      .select("*, cliente:clientes(id, nome, aplicativo, mac, device, telefone, data_vencimento, servidor_id, servidor:servidores(id, nome, custo_mensal))")
      .neq("status", "cancelada")
      .order("created_at", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const chunk = data ?? [];
    all.push(...chunk);
    if (chunk.length < PAGE) break;
    from += PAGE;
  }
  return all;
}

async function fetchAllRevMovs() {
  const PAGE = 1000;
  let from = 0;
  const all: any[] = [];
  while (true) {
    const { data, error } = await supabase
      .from("revendedores_movimentacoes")
      .select("*, revendedor:revendedores(id, nome, telefone), servidor:servidores(id, nome)")
      .eq("tipo", "venda")
      .neq("status_venda", "cancelada")
      .order("created_at", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const chunk = data ?? [];
    all.push(...chunk);
    if (chunk.length < PAGE) break;
    from += PAGE;
  }
  return all;
}

async function fetchAllAtivacoesApps() {
  const PAGE = 1000;
  let from = 0;
  const all: any[] = [];
  while (true) {
    const { data, error } = await supabase
      .from("ativacoes_apps")
      .select("*, servidor:servidores(id, nome)")
      .order("ativado_em", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const chunk = data ?? [];
    all.push(...chunk);
    if (chunk.length < PAGE) break;
    from += PAGE;
  }
  return all;
}

/**
 * Faturamento BRUTO por lançamento ILIMITADO, consolidando todas as fontes
 * (renovações/ativações de clientes + vendas de créditos para revendedores + ativações de apps).
 */
export async function fetchFinanceiro() {
  const [renData, revData, ativData] = await Promise.all([
    fetchAllRenovacoes(),
    fetchAllRevMovs(),
    fetchAllAtivacoesApps(),
  ]);

  const linhasClientes = renData
    .filter((r: any) => {
      if (r.status === "cancelada") return false;
      // Desconsidera registros fantasmas sem dias, sem valores e sem custos
      if (
        Number(r.dias_adicionados || 0) === 0 &&
        Number(r.valor_recebido || 0) === 0 &&
        Number(r.valor_pendente || 0) === 0 &&
        Number(r.custo || 0) === 0
      ) {
        return false;
      }
      return true;
    })
    .map((r: any) => {
      const foiPago =
        !!r.pago_em ||
        (r.status_pagamento === "devendo" && Number(r.valor_pendente || 0) === 0 && Number(r.valor_recebido || 0) > 0);
      const statusNormalizado: "pago" | "devendo" = foiPago
        ? "pago"
        : (r.status_pagamento || (Number(r.valor_recebido || 0) > 0 ? "pago" : "devendo"));
      const isDevendo = statusNormalizado === "devendo";
      const custo = Number(r.custo || 0);
      const valor = isDevendo ? 0 : Number(r.valor_recebido || r.valor_pendente || 0);
      const lucro = isDevendo ? -custo : Number(r.lucro ?? (valor - custo));
      const desc = r.cliente?.nome ?? r.cliente_nome ?? "Cliente";
      const app = r.cliente?.aplicativo ?? r.aplicativo ?? "";
      const srv = r.cliente?.servidor?.nome ?? r.servidor?.nome ?? "";
      const mac = r.cliente?.mac ?? r.mac ?? "";
      const device = r.cliente?.device ?? r.device ?? "";
      const tel = r.cliente?.telefone ?? r.telefone ?? "";
      return {
        id: r.id,
        tipo: "cliente" as const,
        cliente_id: r.cliente_id || r.cliente?.id || null,
        descricao: desc,
        cliente_nome: desc,
        aplicativo: app,
        servidor_nome: srv,
        mac,
        device,
        telefone: tel,
        status_pagamento: statusNormalizado,
        dias_adicionados: r.dias_adicionados,
        valor,
        custo,
        lucro,
        created_at: r.created_at,
        raw: r,
      };
    });

  const linhasRev = revData
    .filter((m: any) => m.tipo === "venda" && m.status_venda !== "cancelada")
    .map((m: any) => {
      const isDevendo = m.status_pagamento === "devendo";
      const custo = Number(m.custo || 0);
      const valor = isDevendo ? 0 : Number(m.valor_pago || 0);
      const lucro = isDevendo ? -custo : Number(m.lucro ?? (valor - custo));
      const desc = m.revendedor?.nome ?? m.revendedor_nome ?? "Revendedor";
      const srv = m.servidor?.nome ?? "";
      const qtd = Number(m.quantidade || 0);
      const isAtivacao = m.motivo?.startsWith("Ativação App:");
      const appDesc = isAtivacao ? m.motivo : `Recarga (${qtd} créditos)`;
      return {
        id: m.id,
        tipo: "revendedor" as const,
        descricao: desc,
        cliente_nome: desc,
        aplicativo: appDesc,
        servidor_nome: srv,
        mac: "",
        device: "",
        telefone: m.revendedor?.telefone ?? "",
        status_pagamento: m.status_pagamento || (valor > 0 ? "pago" : "devendo"),
        quantidade: qtd,
        valor,
        custo,
        lucro,
        created_at: m.created_at,
        raw: m,
      };
    });

  const linhasAtiv = ativData
    // Evita duplicidade com revendedores_movimentacoes (onde ativações de revendedor já são lançadas como venda)
    .filter((a: any) => !a.cliente_nome?.startsWith("Rev:") && !a.observacao?.includes("Revendedor:"))
    .map((a: any) => {
    const app = a.aplicativo ?? a.nome ?? "Ativação de App";
    const clienteNome = a.cliente_nome || a.nome || "Cliente";
    const srv = a.servidor?.nome ?? "";
    const isDevendo = a.status_pagamento === "devendo";
    const custo = Number(a.custo || 0);
    const valor = isDevendo ? 0 : Number(a.valor || 0);
    const lucro = isDevendo ? -custo : Number(a.valor || 0) - custo;
    return {
      id: a.id,
      tipo: "ativacao_app" as const,
      descricao: `${clienteNome} (${app})`,
      cliente_nome: clienteNome,
      aplicativo: app,
      servidor_nome: srv,
      mac: a.mac || "",
      device: a.device || "",
      telefone: "",
      status_pagamento: a.status_pagamento || "pago",
      valor,
      custo,
      lucro,
      created_at: a.ativado_em || a.created_at,
      raw: a,
    };
  });

  return [...linhasClientes, ...linhasRev, ...linhasAtiv];
}

export function localISODate(d: Date | string) {
  const dt = typeof d === "string" ? new Date(d) : d;
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const day = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export type DayAgg = { faturamento: number; lucro: number };

/** Agrupa lançamentos financeiros por dia local (YYYY-MM-DD). */
export function agruparPorDia(rows: any[]): Record<string, DayAgg> {
  const map: Record<string, DayAgg> = {};
  for (const r of rows) {
    const k = localISODate(r.created_at);
    const cur = (map[k] ??= { faturamento: 0, lucro: 0 });
    cur.faturamento += Number(r.valor || 0);
    cur.lucro += Number(r.lucro || 0);
  }
  return map;
}

export function diasNoMes(ano: number, mes: number) {
  return new Date(ano, mes, 0).getDate();
}

export type LinhaApuracao = {
  dia: number;
  data: string;
  faturamento: number;
  lucro: number;
  base: number;
  comissao: number;
  diaria: number;
  fixoDia: number;
  considerado: number;
  totalDia: number;
  acumulado: number;
  usouDiaria: boolean;
  futuro: boolean;
};

export function apurarMes(
  f: Funcionario,
  porDia: Record<string, DayAgg>,
  ano: number,
  mes: number,
  hojeRef: Date = new Date(),
): LinhaApuracao[] {
  const total = diasNoMes(ano, mes);
  const hoje = localISODate(hojeRef);
  const fixoMensal = Number(f.salario_fixo || 0);
  const fixoDiario = total > 0 ? fixoMensal / total : 0;
  const diaria = Number(f.diaria_minima || 0);
  const linhas: LinhaApuracao[] = [];
  let acumulado = 0;

  for (let dia = 1; dia <= total; dia++) {
    const data = `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
    const agg = porDia[data] ?? { faturamento: 0, lucro: 0 };
    const base = f.base_calculo === "lucro" ? agg.lucro : agg.faturamento;
    const comissao = Math.max(0, (base * Number(f.percentual || 0)) / 100);
    const futuro = data > hoje;
    const usouDiaria = !futuro && diaria > 0 && comissao < diaria;
    const considerado = futuro ? 0 : diaria > 0 ? Math.max(comissao, diaria) : comissao;
    const fixoDia = futuro ? 0 : fixoDiario;
    const totalDia = futuro ? 0 : considerado + fixoDia;
    acumulado += totalDia;
    linhas.push({
      dia,
      data,
      faturamento: agg.faturamento,
      lucro: agg.lucro,
      base,
      comissao,
      diaria,
      fixoDia,
      considerado,
      totalDia,
      acumulado,
      usouDiaria,
      futuro,
    });
  }
  return linhas;
}

export type ResumoFolha = {
  totalDiasMes: number;
  decorridos: number;
  fixo: number;
  fixoDiario: number;
  fixoProporcional: number;
  diariaMinima: number;
  diasComMinimo: number;
  fatMes: number;
  lucroMes: number;
  baseMes: number;
  totalComissoes: number;
  totalVariavel: number;
  mediaComissaoDia: number;
  mediaVariavelDia: number;
  totalRecebido: number;
  salarioFixoMaisComissoes: number;
};

/** Calcula os totais da folha respeitando meses de 28, 29, 30 ou 31 dias e o mínimo diário. */
export function calcularResumoFolha(
  f: Funcionario,
  linhas: LinhaApuracao[],
  ano: number,
  mes: number,
  hojeRef: Date = new Date(),
): ResumoFolha {
  const totalDiasMes = diasNoMes(ano, mes);
  const hojeISO = localISODate(hojeRef);
  const ym = `${ano}-${String(mes).padStart(2, "0")}`;
  const currentYM = hojeISO.slice(0, 7);

  const decorridos =
    ym < currentYM
      ? totalDiasMes
      : ym === currentYM
      ? Math.min(totalDiasMes, Number(hojeISO.slice(8, 10)))
      : 0;

  const linhasApuradas = linhas.slice(0, decorridos);
  const fixo = Number(f.salario_fixo || 0);
  const fixoDiario = totalDiasMes > 0 ? fixo / totalDiasMes : 0;
  const fixoProporcional = fixoDiario * decorridos;
  const diariaMinima = Number(f.diaria_minima || 0);

  const fatMes = linhasApuradas.reduce((s, l) => s + l.faturamento, 0);
  const lucroMes = linhasApuradas.reduce((s, l) => s + l.lucro, 0);
  const baseMes = linhasApuradas.reduce((s, l) => s + l.base, 0);
  const totalComissoes = linhasApuradas.reduce((s, l) => s + l.comissao, 0);
  const totalVariavel = linhasApuradas.reduce((s, l) => s + l.considerado, 0);
  const diasComMinimo = linhasApuradas.filter((l) => l.usouDiaria).length;
  const mediaComissaoDia = decorridos > 0 ? totalComissoes / decorridos : 0;
  const mediaVariavelDia = decorridos > 0 ? totalVariavel / decorridos : 0;

  const totalRecebido = fixoProporcional + totalVariavel;
  const salarioFixoMaisComissoes = fixo + totalVariavel;

  return {
    totalDiasMes,
    decorridos,
    fixo,
    fixoDiario,
    fixoProporcional,
    diariaMinima,
    diasComMinimo,
    fatMes,
    lucroMes,
    baseMes,
    totalComissoes,
    totalVariavel,
    mediaComissaoDia,
    mediaVariavelDia,
    totalRecebido,
    salarioFixoMaisComissoes,
  };
}

export function descreverDiaPagamento(
  l: LinhaApuracao,
  f: Funcionario,
  totalDiasMes: number,
  isManual = false,
): string {
  if (l.futuro) {
    return "Dia futuro — aguardando apuração";
  }

  const pct = Number(f.percentual || 0);
  const fixo = Number(f.salario_fixo || 0);
  const baseTipo = f.base_calculo === "lucro" ? "lucro" : "faturamento";
  const baseLabel = isManual ? `${baseTipo} manual` : baseTipo;
  const propLabel = `${currencyBRL(l.fixoDia)} (fixo ${currencyBRL(fixo)} ÷ ${totalDiasMes}d)`;

  if (l.usouDiaria) {
    return `${pct}% s/ ${baseLabel} (${currencyBRL(l.base)}) = ${currencyBRL(l.comissao)} (< mínimo de ${currencyBRL(l.diaria)}). Recebeu ${currencyBRL(l.considerado)} no dia + ${propLabel} = Total do dia: ${currencyBRL(l.totalDia)} — faturamento insuficiente para superar a meta de ${currencyBRL(l.diaria)}.`;
  }

  return `${pct}% s/ ${baseLabel} (${currencyBRL(l.base)}): comissão de ${currencyBRL(l.comissao)} + ${propLabel} = Total do dia: ${currencyBRL(l.totalDia)}.`;
}

import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import { reportHeaderLines, APP_BRAND, APP_SYSTEM, APP_TAGLINE } from "@/lib/app-version";
import { currencyBRL, formatDateBR } from "@/lib/iptv";
import { drawRodolfoTVEmblem } from "@/lib/rodolfo-tv-emblem";
import { FRASE_RODOLFO_TV, formatDateTimeBR } from "@/lib/comprovante-ativacao-generator";

export type PagamentoRow = {
  dia: number;
  faturamento: number;
  comissao: number;
  diaria: number;
  considerado: number;
  fixoDia: number;
  totalDia: number;
  usouDiaria?: boolean;
  futuro?: boolean;
  descricao: string;
};

export type PagamentoResumo = {
  funcionario: string;
  cargo: string;
  dataAdmissao?: string | null;
  baseCalculoLabel?: string;
  periodo: string;
  diasNoMes: number;
  diasDecorridos: number;
  salarioFixo: number;
  salarioFixoDiario: number;
  salarioFixoProporcional: number;
  diariaMinima: number;
  diasComMinimo: number;
  somaComissoesBrutas: number;
  somaVariavelApurada: number;
  mediaVariavelDia: number;
  totalRecebido: number;
  salarioFixoMaisComissoes: number;
};

const COLS = [
  "Dia",
  "Base (R$)",
  "Comissão (%)",
  "Variável Recebida",
  "Fixo / Dia",
  "Total do Dia",
  "Resumo Detalhado",
];

function rowValues(r: PagamentoRow) {
  return [
    String(r.dia).padStart(2, "0"),
    currencyBRL(r.faturamento),
    currencyBRL(r.comissao),
    currencyBRL(r.considerado),
    currencyBRL(r.fixoDia),
    currencyBRL(r.totalDia),
    r.descricao,
  ];
}

function resumoLines(res: PagamentoResumo) {
  return [
    `Funcionário: ${res.funcionario}${res.cargo ? ` (${res.cargo})` : ""}`,
    `Competência: ${res.periodo} (${res.diasDecorridos} de ${res.diasNoMes} dias)`,
    ...(res.baseCalculoLabel ? [`Regime / Base: ${res.baseCalculoLabel}`] : []),
    `Salário fixo (${res.diasNoMes} dias): ${currencyBRL(res.salarioFixo)} | Fixo diário (÷ ${res.diasNoMes}d): ${currencyBRL(res.salarioFixoDiario)}`,
    `Salário fixo proporcional (${res.diasDecorridos}/${res.diasNoMes}d): ${currencyBRL(res.salarioFixoProporcional)}`,
    `Meta mínima diária: ${currencyBRL(res.diariaMinima)} (${res.diasComMinimo} dia(s) com complemento ao mínimo)`,
    `Soma variável apurada (${res.diasDecorridos}d): ${currencyBRL(res.somaVariavelApurada)} (comissão % bruta: ${currencyBRL(res.somaComissoesBrutas)})`,
    `Média variável por dia (${res.diasDecorridos}d): ${currencyBRL(res.mediaVariavelDia)}`,
    `Total recebido até o dia (Fixo prop. + Variável): ${currencyBRL(res.totalRecebido)}`,
    `Salário fixo integral + Variável até o momento: ${currencyBRL(res.salarioFixoMaisComissoes)}`,
  ];
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function baseName(res: PagamentoResumo) {
  return `contracheque-${res.funcionario.replace(/\s+/g, "_")}-${res.periodo.replace(/[^\w]+/g, "_")}`;
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (!text) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 2 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = (text || "").split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

type ContrachequeRenderResult = {
  canvas: HTMLCanvasElement;
  logicalWidth: number;
  logicalHeight: number;
  scale: number;
  breakPoints: number[];
};

/**
 * Renderiza o Contracheque / Demonstrativo Detalhado no padrão visual Rodolfo TV
 * (equivalente ao Comprovante de Ativação), incluindo a discriminação diária completa
 * e pontos seguros de quebra entre linhas para exportação limpa em PDF e PNG.
 */
function renderContrachequeInternal(
  rows: PagamentoRow[],
  res: PagamentoResumo,
): ContrachequeRenderResult {
  const width = 940;
  const padX = 28;
  const cardW = width - padX * 2; // 884px
  const scale = 2;

  const headerH = 168;
  const badgeH = 34;
  const identBoxH = 68;
  const resumoBoxH = 252;
  const diarioHeaderH = 28;
  const diarioFooterH = 34;

  // Larguras das colunas da tabela detalhada dentro de 884px
  const colW = {
    dia: 36,
    base: 80,
    comissao: 74,
    variavel: 82,
    fixoDia: 74,
    totalDia: 84,
    resumo: cardW - (36 + 80 + 74 + 82 + 74 + 84) - 24, // ~430px para resumo detalhado
  };

  // Medidor temporário para calcular linhas quebradas e alturas exatas de cada dia
  const measCanvas = document.createElement("canvas");
  const measCtx = measCanvas.getContext("2d")!;
  measCtx.font = "400 10px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

  const rowLayouts = rows.map((r) => {
    const lines = wrapTextLines(measCtx, r.descricao, colW.resumo);
    const h = Math.max(24, lines.length * 13 + 10);
    return { row: r, lines, height: h };
  });

  const rowsTotalH = rowLayouts.reduce((s, x) => s + x.height, 0);
  const diarioBoxH = diarioHeaderH + rowsTotalH + diarioFooterH;
  const footerH = 104;

  const totalHeight =
    headerH +
    12 +
    badgeH +
    14 +
    14 +
    identBoxH +
    14 +
    14 +
    resumoBoxH +
    14 +
    14 +
    diarioBoxH +
    16 +
    footerH;

  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = totalHeight * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);

  // Fundo claro
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, width, totalHeight);

  // --- 1. CABEÇALHO EMPRESA RODOLFO TV ---
  const grad = ctx.createLinearGradient(0, 0, 0, headerH);
  grad.addColorStop(0, "#080e1a");
  grad.addColorStop(0.55, "#0f172a");
  grad.addColorStop(1, "#162035");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, headerH);

  const centerX = width / 2;
  drawRodolfoTVEmblem(ctx, centerX, 41, 0.84, "eagle");

  ctx.save();
  ctx.textAlign = "center";
  ctx.shadowColor = "rgba(56, 189, 248, 0.45)";
  ctx.shadowBlur = 10;
  ctx.fillStyle = "#ffffff";
  ctx.font = "900 22px -apple-system, BlinkMacSystemFont, 'Montserrat', 'Segoe UI', Roboto, sans-serif";
  ctx.letterSpacing = "4px";
  ctx.fillText(APP_BRAND, centerX, 102);
  ctx.restore();

  ctx.textAlign = "center";
  ctx.fillStyle = "#38bdf8";
  ctx.font = "700 13.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.letterSpacing = "1.2px";
  ctx.fillText("CONTRACHEQUE • DEMONSTRATIVO DETALHADO DE PAGAMENTO", centerX, 125);
  ctx.letterSpacing = "0px";

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "500 11px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(`${APP_SYSTEM} • ${APP_TAGLINE}`, centerX, 143);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "400 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(`Emitido em ${formatDateTimeBR(new Date())}`, centerX, 159);

  let curY = headerH + 12;

  // --- 2. FAIXA DE COMPETÊNCIA ---
  ctx.fillStyle = "#e0f2fe";
  ctx.strokeStyle = "#bae6fd";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(padX, curY, cardW, badgeH, 8);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#0369a1";
  ctx.font = "700 12px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(
    `Competência: ${res.periodo}   •   Mês de ${res.diasNoMes} dias (${currencyBRL(res.salarioFixo)} ÷ ${res.diasNoMes}d = ${currencyBRL(res.salarioFixoDiario)}/dia)   •   ${res.diasDecorridos} dia(s) apurados`,
    centerX,
    curY + 21,
  );
  curY += badgeH + 14;

  const drawSectionLabel = (title: string) => {
    ctx.textAlign = "left";
    ctx.fillStyle = "#64748b";
    ctx.font = "700 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.letterSpacing = "0.8px";
    ctx.fillText(title.toUpperCase(), padX + 2, curY + 4);
    ctx.letterSpacing = "0px";
    curY += 14;
  };

  const drawCardBox = (h: number) => {
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(padX, curY, cardW, h, 10);
    ctx.fill();
    ctx.stroke();
  };

  // --- 3. IDENTIFICAÇÃO DO COLABORADOR ---
  drawSectionLabel("Identificação do Colaborador");
  drawCardBox(identBoxH);

  const midX = padX + cardW / 2;
  ctx.strokeStyle = "#f1f5f9";
  ctx.beginPath();
  ctx.moveTo(padX + 14, curY + identBoxH / 2);
  ctx.lineTo(padX + cardW - 14, curY + identBoxH / 2);
  ctx.moveTo(midX, curY + 10);
  ctx.lineTo(midX, curY + identBoxH - 10);
  ctx.stroke();

  const drawIdentField = (x: number, yPos: number, label: string, val: string, maxW: number) => {
    ctx.textAlign = "left";
    ctx.fillStyle = "#64748b";
    ctx.font = "600 11px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(label, x, yPos);
    const labelW = ctx.measureText(label).width + 8;
    ctx.fillStyle = "#0f172a";
    ctx.font = "700 12px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(fitText(ctx, val, maxW - labelW), x + labelW, yPos);
  };

  drawIdentField(padX + 16, curY + 22, "Colaborador:", res.funcionario, cardW / 2 - 28);
  drawIdentField(midX + 16, curY + 22, "Cargo:", res.cargo || "—", cardW / 2 - 28);
  drawIdentField(
    padX + 16,
    curY + 54,
    "Regime:",
    res.baseCalculoLabel || "Salário Fixo + Comissão",
    cardW / 2 - 28,
  );
  drawIdentField(
    midX + 16,
    curY + 54,
    "Admissão:",
    res.dataAdmissao ? formatDateBR(res.dataAdmissao) : "—",
    cardW / 2 - 28,
  );
  curY += identBoxH + 14;

  // --- 4. RESUMO FINANCEIRO DISCRIMINADO ---
  drawSectionLabel("Resumo Financeiro Discriminado");
  drawCardBox(resumoBoxH);

  const ledgerRows: { label: string; value: string; color?: string }[] = [
    {
      label: `Salário Fixo Cadastrado (mês de ${res.diasNoMes} dias → ${currencyBRL(res.salarioFixoDiario)}/dia)`,
      value: currencyBRL(res.salarioFixo),
    },
    {
      label: `Salário Fixo Proporcional até o dia (${res.diasDecorridos} de ${res.diasNoMes} dias)`,
      value: currencyBRL(res.salarioFixoProporcional),
    },
    {
      label: `Soma das Comissões Brutas (% apurado nos ${res.diasDecorridos} dias)`,
      value: currencyBRL(res.somaComissoesBrutas),
    },
    {
      label: `Variável Apurada com Meta Mínima de ${currencyBRL(res.diariaMinima)} (${res.diasComMinimo} dia(s) no mínimo)`,
      value: currencyBRL(res.somaVariavelApurada),
      color: "#15803d",
    },
    {
      label: `Média Variável por Dia (${currencyBRL(res.somaVariavelApurada)} ÷ ${res.diasDecorridos} dia(s))`,
      value: currencyBRL(res.mediaVariavelDia),
    },
  ];

  const ledgerH = 32;
  ledgerRows.forEach((lr, idx) => {
    const ry = curY + 10 + idx * ledgerH;
    if (idx > 0) {
      ctx.strokeStyle = "#f1f5f9";
      ctx.beginPath();
      ctx.moveTo(padX + 14, ry);
      ctx.lineTo(padX + cardW - 14, ry);
      ctx.stroke();
    }
    ctx.textAlign = "left";
    ctx.fillStyle = "#475569";
    ctx.font = "500 12px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(lr.label, padX + 16, ry + 21);

    ctx.textAlign = "right";
    ctx.fillStyle = lr.color || "#0f172a";
    ctx.font = "700 12.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(lr.value, padX + cardW - 16, ry + 21);
  });

  const boxesY = curY + 10 + ledgerRows.length * ledgerH + 12;
  const boxGap = 12;
  const halfBoxW = (cardW - 32 - boxGap) / 2;
  const totalBoxH = 58;

  // Caixa 1: Total Recebido (Fixo prop. + Variável)
  ctx.fillStyle = "#eff6ff";
  ctx.strokeStyle = "#93c5fd";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(padX + 16, boxesY, halfBoxW, totalBoxH, 8);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = "#1d4ed8";
  ctx.font = "700 10px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText("TOTAL RECEBIDO ATÉ O DIA (FIXO PROP. + VARIÁVEL)", padX + 26, boxesY + 18);
  ctx.fillStyle = "#1e3a8a";
  ctx.font = "900 18px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(currencyBRL(res.totalRecebido), padX + 26, boxesY + 44);

  // Caixa 2: Salário Fixo + Variável
  const rightBoxX = padX + 16 + halfBoxW + boxGap;
  ctx.fillStyle = "#ecfdf5";
  ctx.strokeStyle = "#6ee7b7";
  ctx.beginPath();
  ctx.roundRect(rightBoxX, boxesY, halfBoxW, totalBoxH, 8);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = "#047857";
  ctx.font = "700 10px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText("SALÁRIO FIXO INTEGRAL + COMISSÕES / MÍNIMOS", rightBoxX + 10, boxesY + 18);
  ctx.fillStyle = "#065f46";
  ctx.font = "900 18px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(currencyBRL(res.salarioFixoMaisComissoes), rightBoxX + 10, boxesY + 44);

  curY += resumoBoxH + 14;

  const breakPoints: number[] = [];

  // --- 5. DISCRIMINAÇÃO DIÁRIA COMPLETA ---
  drawSectionLabel(`Discriminação Diária Completa (${res.diasNoMes} dias)`);
  drawCardBox(diarioBoxH);

  ctx.fillStyle = "#f1f5f9";
  ctx.beginPath();
  ctx.roundRect(padX + 1, curY + 1, cardW - 2, diarioHeaderH, [9, 9, 0, 0]);
  ctx.fill();

  const xDia = padX + 12;
  const xBaseEnd = xDia + colW.dia + colW.base;
  const xComEnd = xBaseEnd + colW.comissao;
  const xVarEnd = xComEnd + colW.variavel;
  const xFixoEnd = xVarEnd + colW.fixoDia;
  const xTotEnd = xFixoEnd + colW.totalDia;
  const xResumoStart = xTotEnd + 14;

  ctx.fillStyle = "#334155";
  ctx.font = "700 10px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("DIA", xDia, curY + 18);
  ctx.textAlign = "right";
  ctx.fillText("BASE", xBaseEnd, curY + 18);
  ctx.fillText("COM. (%)", xComEnd, curY + 18);
  ctx.fillText("VARIÁVEL", xVarEnd, curY + 18);
  ctx.fillText("FIXO/DIA", xFixoEnd, curY + 18);
  ctx.fillText("TOTAL DIA", xTotEnd, curY + 18);
  ctx.textAlign = "left";
  ctx.fillText("RESUMO DETALHADO", xResumoStart, curY + 18);

  let yRow = curY + diarioHeaderH;
  breakPoints.push(yRow);

  rowLayouts.forEach(({ row: r, lines, height }, idx) => {
    const isFuture = !!r.futuro;
    if (idx % 2 === 1) {
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(padX + 1, yRow, cardW - 2, height);
    }

    ctx.strokeStyle = "#f1f5f9";
    ctx.beginPath();
    ctx.moveTo(padX + 10, yRow);
    ctx.lineTo(padX + cardW - 10, yRow);
    ctx.stroke();

    const firstBaselineY = yRow + 16;

    ctx.textAlign = "left";
    ctx.fillStyle = isFuture ? "#94a3b8" : "#0f172a";
    ctx.font = "700 10.5px Consolas, Monaco, monospace";
    ctx.fillText(String(r.dia).padStart(2, "0"), xDia, firstBaselineY);

    ctx.textAlign = "right";
    ctx.fillStyle = isFuture ? "#94a3b8" : "#475569";
    ctx.font = "500 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(isFuture ? "—" : currencyBRL(r.faturamento), xBaseEnd, firstBaselineY);

    ctx.fillStyle = isFuture ? "#94a3b8" : "#475569";
    ctx.fillText(isFuture ? "—" : currencyBRL(r.comissao), xComEnd, firstBaselineY);

    ctx.fillStyle = isFuture ? "#94a3b8" : r.usouDiaria ? "#d97706" : "#15803d";
    ctx.font = isFuture
      ? "500 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
      : "700 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(isFuture ? "—" : currencyBRL(r.considerado), xVarEnd, firstBaselineY);

    ctx.fillStyle = isFuture ? "#94a3b8" : "#475569";
    ctx.font = "500 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(isFuture ? "—" : currencyBRL(r.fixoDia), xFixoEnd, firstBaselineY);

    ctx.fillStyle = isFuture ? "#94a3b8" : "#0f172a";
    ctx.font = isFuture
      ? "500 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
      : "700 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(isFuture ? "—" : currencyBRL(r.totalDia), xTotEnd, firstBaselineY);

    ctx.textAlign = "left";
    ctx.fillStyle = isFuture ? "#94a3b8" : r.usouDiaria ? "#92400e" : "#334155";
    ctx.font = "400 10px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    lines.forEach((ln, li) => {
      ctx.fillText(ln, xResumoStart, firstBaselineY + li * 13);
    });

    yRow += height;
    breakPoints.push(yRow);
  });

  // Rodapé interno da tabela
  const footTableY = curY + diarioBoxH - diarioFooterH;
  ctx.fillStyle = "#f1f5f9";
  ctx.beginPath();
  ctx.roundRect(padX + 1, footTableY, cardW - 2, diarioFooterH - 1, [0, 0, 9, 9]);
  ctx.fill();

  ctx.strokeStyle = "#cbd5e1";
  ctx.beginPath();
  ctx.moveTo(padX + 1, footTableY);
  ctx.lineTo(padX + cardW - 1, footTableY);
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = "#0f172a";
  ctx.font = "700 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(`TOTAIS (${res.diasDecorridos}/${res.diasNoMes}d)`, xDia, footTableY + 21);

  ctx.textAlign = "right";
  ctx.fillStyle = "#475569";
  ctx.fillText(currencyBRL(res.somaComissoesBrutas), xComEnd, footTableY + 21);
  ctx.fillStyle = "#15803d";
  ctx.fillText(currencyBRL(res.somaVariavelApurada), xVarEnd, footTableY + 21);
  ctx.fillStyle = "#0f172a";
  ctx.fillText(currencyBRL(res.salarioFixoProporcional), xFixoEnd, footTableY + 21);
  ctx.fillStyle = "#1e3a8a";
  ctx.fillText(currencyBRL(res.totalRecebido), xTotEnd, footTableY + 21);

  ctx.textAlign = "left";
  ctx.fillStyle = "#475569";
  ctx.font = "600 10px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(
    `Média variável/dia: ${currencyBRL(res.mediaVariavelDia)} • Fixo integral + variável: ${currencyBRL(res.salarioFixoMaisComissoes)}`,
    xResumoStart,
    footTableY + 21,
  );

  curY += diarioBoxH + 16;
  breakPoints.push(curY);

  // --- 6. ASSINATURA & RODAPÉ PADRÃO RODOLFO TV ---
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, curY);
  ctx.lineTo(width - padX, curY);
  ctx.stroke();
  ctx.restore();

  curY += 22;
  ctx.textAlign = "center";
  ctx.fillStyle = "#475569";
  ctx.font = "500 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(
    "Recebi os valores discriminados neste demonstrativo.   Data: ____/____/______   Assinatura: _________________________________",
    centerX,
    curY,
  );

  curY += 24;
  ctx.fillStyle = "#334155";
  ctx.font = "600 11.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(FRASE_RODOLFO_TV, centerX, curY);

  curY += 17;
  ctx.fillStyle = "#94a3b8";
  ctx.font = "400 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(
    `Demonstrativo gerado automaticamente pela ${APP_BRAND} (${APP_SYSTEM}). Documento para controle interno sem valor fiscal.`,
    centerX,
    curY,
  );

  breakPoints.push(totalHeight);

  return {
    canvas,
    logicalWidth: width,
    logicalHeight: totalHeight,
    scale,
    breakPoints,
  };
}

export function renderContrachequeCanvas(
  rows: PagamentoRow[],
  res: PagamentoResumo,
): HTMLCanvasElement {
  return renderContrachequeInternal(rows, res).canvas;
}

/* ------------------------------- TXT -------------------------------- */
export function exportTXT(rows: PagamentoRow[], res: PagamentoResumo) {
  const lines = [
    ...reportHeaderLines("CONTRACHEQUE — PLANILHA DE PAGAMENTOS"),
    "",
    ...resumoLines(res),
    "",
    COLS.join(" | "),
    "-".repeat(120),
    ...rows.map((r) => rowValues(r).join(" | ")),
  ];
  download(new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }), `${baseName(res)}.txt`);
}

/* ------------------------------ EXCEL ------------------------------- */
export function exportXLSX(rows: PagamentoRow[], res: PagamentoResumo) {
  const aoa: any[][] = [
    ...reportHeaderLines("CONTRACHEQUE — PLANILHA DE PAGAMENTOS").map((l) => [l]),
    [],
    ...resumoLines(res).map((l) => [l]),
    [],
    COLS,
    ...rows.map(rowValues),
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = [
    { wch: 6 },
    { wch: 16 },
    { wch: 15 },
    { wch: 16 },
    { wch: 14 },
    { wch: 16 },
    { wch: 95 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Contracheque");
  XLSX.writeFile(wb, `${baseName(res)}.xlsx`);
}

/* ------------------------------- PDF -------------------------------- */
export function exportPDF(rows: PagamentoRow[], res: PagamentoResumo) {
  const rendered = renderContrachequeInternal(rows, res);
  const { canvas, logicalWidth, logicalHeight, scale, breakPoints } = rendered;

  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = pdf.internal.pageSize.getWidth(); // 210mm
  const pageH = pdf.internal.pageSize.getHeight(); // 297mm

  const marginX = 8;
  const marginY = 8;
  const targetW = pageW - marginX * 2; // 194mm
  const maxPageCanvasH = (pageH - marginY * 2) * (logicalWidth / targetW);

  let sliceStart = 0;
  let pageIndex = 0;

  while (sliceStart < logicalHeight - 1) {
    const idealEnd = sliceStart + maxPageCanvasH;
    let sliceEnd = logicalHeight;

    if (idealEnd < logicalHeight) {
      const candidates = breakPoints.filter((bp) => bp > sliceStart + 40 && bp <= idealEnd);
      sliceEnd = candidates.length > 0 ? candidates[candidates.length - 1] : Math.min(logicalHeight, idealEnd);
    }

    const sliceH = Math.max(1, sliceEnd - sliceStart);
    const sliceCanvas = document.createElement("canvas");
    sliceCanvas.width = logicalWidth * scale;
    sliceCanvas.height = Math.ceil(sliceH * scale);
    const sCtx = sliceCanvas.getContext("2d")!;
    sCtx.fillStyle = "#f8fafc";
    sCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
    sCtx.drawImage(
      canvas,
      0,
      sliceStart * scale,
      logicalWidth * scale,
      sliceH * scale,
      0,
      0,
      logicalWidth * scale,
      sliceH * scale,
    );

    if (pageIndex > 0) pdf.addPage();
    const targetH = (sliceH / logicalWidth) * targetW;
    pdf.addImage(
      sliceCanvas.toDataURL("image/png"),
      "PNG",
      marginX,
      marginY,
      targetW,
      targetH,
      undefined,
      "FAST",
    );

    sliceStart = sliceEnd;
    pageIndex++;
  }

  pdf.save(`${baseName(res)}.pdf`);
}

/* ------------------------------- PNG -------------------------------- */
export function exportPNG(rows: PagamentoRow[], res: PagamentoResumo) {
  const canvas = renderContrachequeCanvas(rows, res);
  canvas.toBlob((b) => {
    if (b) download(b, `${baseName(res)}.png`);
  }, "image/png");
}

/* ------------------------------ DOCX -------------------------------- */
export async function exportDOCX(rows: PagamentoRow[], res: PagamentoResumo) {
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle, AlignmentType } =
    await import("docx");
  const header = reportHeaderLines("CONTRACHEQUE — PLANILHA DE PAGAMENTOS");
  const border = { style: BorderStyle.SINGLE, size: 1, color: "CCCCCC" };
  const borders = { top: border, bottom: border, left: border, right: border };
  const widths = [700, 1400, 1300, 1400, 1300, 1400, 3940];
  const total = widths.reduce((a, b) => a + b, 0);

  const cell = (text: string, i: number, bold = false, fill?: string) =>
    new TableCell({
      borders,
      width: { size: widths[i], type: WidthType.DXA },
      shading: fill ? { fill, type: ShadingType.CLEAR } : undefined,
      margins: { top: 60, bottom: 60, left: 80, right: 80 },
      children: [new Paragraph({ children: [new TextRun({ text, bold, size: 16 })] })],
    });

  const doc = new Document({
    styles: { default: { document: { run: { font: "Arial", size: 20 } } } },
    sections: [
      {
        properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 900, right: 700, bottom: 900, left: 700 } } },
        children: [
          new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: header[0], bold: true, size: 32 })] }),
          new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: header[1], bold: true, size: 24 })] }),
          new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: header[2], size: 18 })] }),
          new Paragraph({ children: [new TextRun({ text: "CONTRACHEQUE — DEMONSTRATIVO DETALHADO DE PAGAMENTO", bold: true, size: 24, color: "2563EB" })], spacing: { before: 200, after: 160 } }),
          ...resumoLines(res).map((l) => new Paragraph({ children: [new TextRun({ text: l, size: 18 })] })),
          new Paragraph({ children: [new TextRun("")] }),
          new Table({
            width: { size: total, type: WidthType.DXA },
            columnWidths: widths,
            rows: [
              new TableRow({ children: COLS.map((c, i) => cell(c, i, true, "D5E8F0")) }),
              ...rows.map((r) => new TableRow({ children: rowValues(r).map((v, i) => cell(v, i)) })),
            ],
          }),
        ],
      },
    ],
  });
  const blob = await Packer.toBlob(doc);
  download(blob, `${baseName(res)}.docx`);
}

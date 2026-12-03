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
  descricao: string;
  futuro?: boolean;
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
  salarioFixoProporcional: number;
  somaComissoes: number;
  mediaComissaoDia: number;
  totalRecebido: number;
  salarioFixoMaisComissoes: number;
};

const COLS = ["Dia", "Base do dia", "Comissão", "Resumo"];

function rowValues(r: PagamentoRow) {
  return [
    String(r.dia).padStart(2, "0"),
    currencyBRL(r.faturamento),
    currencyBRL(r.comissao),
    r.descricao,
  ];
}

function resumoLines(res: PagamentoResumo) {
  return [
    `Funcionário: ${res.funcionario}${res.cargo ? ` (${res.cargo})` : ""}`,
    `Competência: ${res.periodo} (${res.diasDecorridos} de ${res.diasNoMes} dias)`,
    ...(res.baseCalculoLabel ? [`Regime / Base: ${res.baseCalculoLabel}`] : []),
    `Salário fixo (${res.diasNoMes} dias): ${currencyBRL(res.salarioFixo)} | Proporcional (${res.diasDecorridos}d): ${currencyBRL(res.salarioFixoProporcional)}`,
    `Soma das comissões (${res.diasDecorridos}d): ${currencyBRL(res.somaComissoes)}`,
    `Média de comissões por dia: ${currencyBRL(res.mediaComissaoDia)}`,
    `Total recebido até o dia (Fixo prop. + Comissões): ${currencyBRL(res.totalRecebido)}`,
    `Salário fixo + Comissões até o momento: ${currencyBRL(res.salarioFixoMaisComissoes)}`,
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

/**
 * Renderiza o Contracheque / Demonstrativo de Pagamento no padrão visual Rodolfo TV
 * (equivalente ao Comprovante de Ativação), resumido para caber em 1 página A4/PNG.
 */
export function renderContrachequeCanvas(
  rows: PagamentoRow[],
  res: PagamentoResumo,
): HTMLCanvasElement {
  const width = 760;
  const padX = 28;
  const cardW = width - padX * 2;
  const scale = 2;

  const headerH = 172;
  const badgeH = 34;
  const identBoxH = 68;
  const resumoBoxH = 202;
  const half = Math.ceil(rows.length / 2);
  const rowH = 21;
  const diarioHeaderH = 26;
  const diarioFooterH = 28;
  const diarioBoxH = diarioHeaderH + half * rowH + diarioFooterH + 8;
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

  // Fundo geral claro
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
  drawRodolfoTVEmblem(ctx, centerX, 42, 0.85, "eagle");

  ctx.save();
  ctx.textAlign = "center";
  ctx.shadowColor = "rgba(56, 189, 248, 0.45)";
  ctx.shadowBlur = 10;
  ctx.fillStyle = "#ffffff";
  ctx.font = "900 22px -apple-system, BlinkMacSystemFont, 'Montserrat', 'Segoe UI', Roboto, sans-serif";
  ctx.letterSpacing = "4px";
  ctx.fillText(APP_BRAND, centerX, 104);
  ctx.restore();

  ctx.textAlign = "center";
  ctx.fillStyle = "#38bdf8";
  ctx.font = "700 13.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.letterSpacing = "1.2px";
  ctx.fillText("CONTRACHEQUE • DEMONSTRATIVO DE PAGAMENTO", centerX, 127);
  ctx.letterSpacing = "0px";

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "500 11px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(`${APP_SYSTEM} • ${APP_TAGLINE}`, centerX, 145);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "400 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(`Emitido em ${formatDateTimeBR(new Date())}`, centerX, 161);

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
  ctx.font = "700 12.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(
    `Competência: ${res.periodo}   •   Mês de ${res.diasNoMes} dias   •   ${res.diasDecorridos} dia(s) apurados`,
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

  // --- 4. RESUMO FINANCEIRO (CONTRACHEQUE) ---
  drawSectionLabel("Resumo de Valores do Período");
  drawCardBox(resumoBoxH);

  const ledgerRows: { label: string; value: string; color?: string }[] = [
    {
      label: `Salário Fixo (cadastro — mês de ${res.diasNoMes} dias)`,
      value: currencyBRL(res.salarioFixo),
    },
    {
      label: `Salário Fixo Proporcional (${res.diasDecorridos} de ${res.diasNoMes} dias)`,
      value: currencyBRL(res.salarioFixoProporcional),
    },
    {
      label: `Soma das Comissões (${res.diasDecorridos} dia(s) apurados)`,
      value: currencyBRL(res.somaComissoes),
      color: "#15803d",
    },
    {
      label: `Média de Comissões por Dia (Total ÷ ${res.diasDecorridos}d)`,
      value: currencyBRL(res.mediaComissaoDia),
    },
  ];

  const ledgerH = 28;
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
    ctx.fillText(lr.label, padX + 16, ry + 18);

    ctx.textAlign = "right";
    ctx.fillStyle = lr.color || "#0f172a";
    ctx.font = "700 12.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(lr.value, padX + cardW - 16, ry + 18);
  });

  // Dois cartões de total no final do resumo financeiro
  const boxesY = curY + 10 + ledgerRows.length * ledgerH + 12;
  const boxGap = 12;
  const halfBoxW = (cardW - 32 - boxGap) / 2;
  const totalBoxH = 56;

  // Caixa 1: Total Recebido (Fixo prop. + Comissões)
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
  ctx.fillText("TOTAL RECEBIDO ATÉ O DIA (FIXO PROP. + COMISSÕES)", padX + 26, boxesY + 17);
  ctx.fillStyle = "#1e3a8a";
  ctx.font = "900 17px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(currencyBRL(res.totalRecebido), padX + 26, boxesY + 42);

  // Caixa 2: Salário Fixo Integral + Comissões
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
  ctx.fillText("SALÁRIO FIXO + COMISSÕES ATÉ O MOMENTO", rightBoxX + 10, boxesY + 17);
  ctx.fillStyle = "#065f46";
  ctx.font = "900 17px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(currencyBRL(res.salarioFixoMaisComissoes), rightBoxX + 10, boxesY + 42);

  curY += resumoBoxH + 14;

  // --- 5. DEMONSTRATIVO DIÁRIO RESUMIDO (2 COLUNAS PARA CABER EM 1 FOLHA) ---
  drawSectionLabel(`Demonstrativo Diário Resumido (${res.diasNoMes} dias)`);
  drawCardBox(diarioBoxH);

  // Cabeçalho da grade 2 colunas
  ctx.fillStyle = "#f1f5f9";
  ctx.beginPath();
  ctx.roundRect(padX + 1, curY + 1, cardW - 2, diarioHeaderH, [9, 9, 0, 0]);
  ctx.fill();

  const drawSubHead = (startX: number, colW: number) => {
    ctx.fillStyle = "#334155";
    ctx.font = "700 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("DIA", startX + 12, curY + 17);
    ctx.textAlign = "right";
    ctx.fillText("BASE", startX + colW * 0.56, curY + 17);
    ctx.fillText("COMISSÃO", startX + colW - 12, curY + 17);
  };

  const colPaneW = cardW / 2;
  drawSubHead(padX, colPaneW);
  drawSubHead(padX + colPaneW, colPaneW);

  // Divisor central vertical entre as 2 metades do mês
  ctx.strokeStyle = "#cbd5e1";
  ctx.beginPath();
  ctx.moveTo(padX + colPaneW, curY + 4);
  ctx.lineTo(padX + colPaneW, curY + diarioBoxH - diarioFooterH);
  ctx.stroke();

  const drawDailyCell = (r: PagamentoRow | undefined, startX: number, yRow: number, colW: number) => {
    if (!r) return;
    const isFuture = !!r.futuro;
    const textY = yRow + 14;

    ctx.textAlign = "left";
    ctx.fillStyle = isFuture ? "#94a3b8" : "#0f172a";
    ctx.font = "600 10.5px Consolas, Monaco, monospace";
    ctx.fillText(String(r.dia).padStart(2, "0"), startX + 12, textY);

    ctx.textAlign = "right";
    ctx.fillStyle = isFuture ? "#94a3b8" : "#475569";
    ctx.font = "500 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(isFuture ? "—" : currencyBRL(r.faturamento), startX + colW * 0.56, textY);

    ctx.fillStyle = isFuture ? "#94a3b8" : r.comissao > 0 ? "#15803d" : "#64748b";
    ctx.font = r.comissao > 0 && !isFuture
      ? "700 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
      : "500 10.5px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(isFuture ? "—" : currencyBRL(r.comissao), startX + colW - 12, textY);
  };

  for (let i = 0; i < half; i++) {
    const yRow = curY + diarioHeaderH + 4 + i * rowH;
    if (i % 2 === 1) {
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(padX + 2, yRow, cardW - 4, rowH);
    }
    drawDailyCell(rows[i], padX, yRow, colPaneW);
    drawDailyCell(rows[i + half], padX + colPaneW, yRow, colPaneW);
  }

  // Re-desenha divisor vertical sobre faixas zebradas
  ctx.strokeStyle = "#e2e8f0";
  ctx.beginPath();
  ctx.moveTo(padX + colPaneW, curY + 4);
  ctx.lineTo(padX + colPaneW, curY + diarioBoxH - diarioFooterH);
  ctx.stroke();

  // Rodapé interno da tabela (totais resumidos)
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
  ctx.font = "700 11px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(`APURADO: ${res.diasDecorridos}/${res.diasNoMes} DIAS`, padX + 14, footTableY + 18);

  ctx.textAlign = "right";
  ctx.fillStyle = "#15803d";
  ctx.font = "700 11px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(
    `Comissões: ${currencyBRL(res.somaComissoes)}   •   Média/dia: ${currencyBRL(res.mediaComissaoDia)}`,
    padX + cardW - 14,
    footTableY + 18,
  );

  curY += diarioBoxH + 16;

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
    "Recebi os valores discriminados neste demonstrativo.   Data: ____/____/______   Assinatura: _________________________",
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

  return canvas;
}

/* ------------------------------- TXT -------------------------------- */
export function exportTXT(rows: PagamentoRow[], res: PagamentoResumo) {
  const lines = [
    ...reportHeaderLines("CONTRACHEQUE — PLANILHA DE PAGAMENTOS"),
    "",
    ...resumoLines(res),
    "",
    COLS.join(" | "),
    "-".repeat(72),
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
  ws["!cols"] = [{ wch: 6 }, { wch: 16 }, { wch: 16 }, { wch: 28 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Contracheque");
  XLSX.writeFile(wb, `${baseName(res)}.xlsx`);
}

/* ------------------------------- PDF -------------------------------- */
export function exportPDF(rows: PagamentoRow[], res: PagamentoResumo) {
  const canvas = renderContrachequeCanvas(rows, res);
  const imgData = canvas.toDataURL("image/png");
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();

  const maxW = pageW - 20;
  const maxH = pageH - 16;
  const ratio = canvas.width / canvas.height;
  let targetW = maxW;
  let targetH = targetW / ratio;

  if (targetH > maxH) {
    targetH = maxH;
    targetW = targetH * ratio;
  }

  const targetX = (pageW - targetW) / 2;
  const targetY = (pageH - targetH) / 2;
  pdf.addImage(imgData, "PNG", targetX, targetY, targetW, targetH, undefined, "FAST");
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
  const widths = [900, 2200, 2200, 5140];
  const total = widths.reduce((a, b) => a + b, 0);

  const cell = (text: string, i: number, bold = false, fill?: string) =>
    new TableCell({
      borders,
      width: { size: widths[i], type: WidthType.DXA },
      shading: fill ? { fill, type: ShadingType.CLEAR } : undefined,
      margins: { top: 60, bottom: 60, left: 100, right: 100 },
      children: [new Paragraph({ children: [new TextRun({ text, bold, size: 18 })] })],
    });

  const doc = new Document({
    styles: { default: { document: { run: { font: "Arial", size: 20 } } } },
    sections: [
      {
        properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1000, right: 900, bottom: 1000, left: 900 } } },
        children: [
          new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: header[0], bold: true, size: 32 })] }),
          new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: header[1], bold: true, size: 24 })] }),
          new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: header[2], size: 18 })] }),
          new Paragraph({ children: [new TextRun({ text: "CONTRACHEQUE — DEMONSTRATIVO DE PAGAMENTO", bold: true, size: 24, color: "2563EB" })], spacing: { before: 200, after: 160 } }),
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

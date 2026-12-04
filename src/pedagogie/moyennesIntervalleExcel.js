import { valeurCellule } from "../moyennesIntervalle.js";
// Liste des eleves d'un intervalle de moyenne en Excel (exceljs, charge seulement au moment du telechargement).
// La moyenne, le rang et le numero sont de vrais nombres (tri et calculs possibles) ; les colonnes libres sont vides, avec leurs bordures.

// p : { colonnes, lignes, supplement, titre, infos:[...], note, settings, ExcelJS }  ->  Uint8Array / Buffer du fichier .xlsx
export async function creerListeExcel(p) {
  const ExcelJS = p.ExcelJS || (await import("exceljs")).default;
  const classeur = new ExcelJS.Workbook();
  classeur.creator = "ERP CAPV";
  const feuille = classeur.addWorksheet("Moyennes");
  const n = p.colonnes.length;
  const st = p.settings || {};
  const aligner = (c) => (c.align === "center" ? "center" : "left");
  const fin = (r) => { if (n > 1) feuille.mergeCells(r, 1, r, n); };

  let r = 1;
  feuille.getCell(r, 1).value = st.nom_etablissement || "Établissement";
  feuille.getCell(r, 1).font = { bold: true, size: 15, color: { argb: "FF16345C" } }; fin(r); r++;
  feuille.getCell(r, 1).value = p.titre;
  feuille.getCell(r, 1).font = { bold: true, size: 12, color: { argb: "FF16345C" } }; fin(r); r++;
  p.infos.forEach((t) => { feuille.getCell(r, 1).value = t; feuille.getCell(r, 1).font = { size: 10, color: { argb: "FF555E6E" } }; fin(r); r++; });
  r++;
  const ligneTitres = r;
  p.colonnes.forEach((c, i) => {
    const cell = feuille.getCell(r, i + 1);
    cell.value = c.titre;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF16345C" } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } };
  });
  feuille.getRow(r).height = 22;
  r++;
  const largeurs = p.colonnes.map((c) => Math.max(c.largeur || 12, String(c.titre).length + 3));
  p.lignes.forEach((l, i) => {
    p.colonnes.forEach((c, j) => {
      const cell = feuille.getCell(r, j + 1);
      if (c.cle === "moyenne") { cell.value = l.moyenne; cell.numFmt = "0.00"; if (l.incomplet) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFE3B3" } }; }
      else if (c.cle === "num") cell.value = i + 1;
      else if (c.cle === "rang") cell.value = l.rang || null;
      else cell.value = valeurCellule(l, c.cle, i + 1, p.supplement) || null;
      cell.alignment = { horizontal: aligner(c), vertical: "middle" };
      cell.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } };
      const longueur = String(cell.value === null || cell.value === undefined ? "" : cell.value).length + 2;
      if (!c.libre && longueur > largeurs[j]) largeurs[j] = Math.min(longueur, 40);
    });
    feuille.getRow(r).height = 18;
    r++;
  });
  if (p.note) { r++; feuille.getCell(r, 1).value = p.note; feuille.getCell(r, 1).font = { italic: true, size: 9, color: { argb: "FF555E6E" } }; fin(r); }
  p.colonnes.forEach((c, j) => { feuille.getColumn(j + 1).width = largeurs[j]; });
  feuille.views = [{ state: "frozen", ySplit: ligneTitres }];
  if (p.lignes.length) feuille.autoFilter = { from: { row: ligneTitres, column: 1 }, to: { row: ligneTitres + p.lignes.length, column: n } };
  feuille.pageSetup = { orientation: n > 6 ? "landscape" : "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  return classeur.xlsx.writeBuffer();
}

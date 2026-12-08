import test from "node:test";
import assert from "node:assert/strict";
import { extractRows, formatFreight, formatMessage } from "./parser.js";
import { DEFAULT_LOCATION_LINKS, findLocationLink } from "./location-links.js";

const columnBoundaries = [0, 80, 446, 566, 679, 773, 839, 1076, 1212, 1280];

function words(items, y) {
  return items.map(([text, x, width = 25]) => ({
    text,
    bbox: { x0: x, x1: x + width, y0: y, y1: y + 10 },
  }));
}

test("extracts the matching row columns and the date from the first header line", () => {
  const rows = extractRows({
    columnBoundaries,
    lines: [
      {
        text: "SEXTA-FEIRA 04/12",
        bbox: { y0: 0, y1: 20 },
        words: words([["SEXTA-FEIRA", 500, 90], ["04/12", 600, 35]], 5),
      },
      {
        bbox: { y0: 25, y1: 45 },
        words: words(
          [
            ["ORIGEM", 5],
            ["DESTINO", 85],
            ["ENTREGA", 450],
            ["CLIENTE", 570],
            ["FRETE", 680],
            ["CTE", 730],
            ["HORARIO", 775],
            ["MOTORISTA", 840],
            ["PLACAS", 1080],
            ["VALOR", 1215],
            ["FF", 1250],
          ],
          30,
        ),
      },
      {
        bbox: { y0: 48, y1: 68 },
        words: words(
          [
            ["ITAJAI", 5],
            ["SC", 45],
            ["ITAJAI", 85],
            ["SC", 130],
            ["X", 155],
            ["CAMPO", 180],
            ["GRANDE", 240],
            ["MT", 305],
            ["07/12", 450],
            ["E", 490],
            ["08/12", 505],
            ["MAGNUM", 570],
            ["PNEUS", 625],
            ["R$", 680],
            ["17.900,00", 710, 55],
            ["13:30", 775],
            ["CARLOS", 840],
            ["AUGUSTO", 890],
            ["GALO", 950],
            ["R$", 1215],
            ["13.500,00", 1240, 38],
          ],
          50,
        ),
      },
    ],
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].driver, "CARLOS AUGUSTO GALO");
  assert.equal(rows[0].origin, "ITAJAI SC");
  assert.equal(rows[0].client, "MAGNUM PNEUS");
  assert.equal(rows[0].destination, "CAMPO GRANDE MT");
  assert.equal(rows[0].schedule, "07/12 E 08/12");
  assert.equal(rows[0].freight, "R$ 13.500,00");
  assert.equal(rows[0].pickup, "SEXTA-FEIRA 04/12");
});

test("combines OCR headers split across multiple lines", () => {
  const rows = extractRows({
    columnBoundaries,
    lines: [
      {
        bbox: { y0: 60, y1: 80 },
        words: words(
          [
            ["ITAJAI", 5],
            ["SC", 45],
            ["CAMPO", 85],
            ["MAGNUM", 570],
            ["PNEUS", 625],
            ["07/12", 450],
            ["CARLOS", 840],
            ["GALO", 890],
            ["R$", 1215],
            ["13.500,00", 1240, 38],
          ],
          65,
        ),
      },
    ],
    headerLines: [
      {
        bbox: { y0: 10, y1: 25 },
        words: words(
          [
            ["ORIGEM", 5],
            ["DESMINO", 85],
            ["ENTREGA", 450],
            ["LCUENEE", 570],
            ["MOTORSTA", 840],
            ["VALORFF", 1215],
          ],
          12,
        ),
      },
      {
        bbox: { y0: 28, y1: 42 },
        words: words([["O", 605], ["CLIENTE", 570], ["FF", 1240]], 30),
      },
    ],
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].driver, "CARLOS GALO");
  assert.equal(rows[0].origin, "ITAJAI SC");
  assert.equal(rows[0].client, "MAGNUM PNEUS");
  assert.equal(rows[0].freight, "R$ 13.500,00");
});

test("extracts a row using the OCR aliases from the supplied image", () => {
  const rows = extractRows({
    columnBoundaries: [0, 149, 817, 1032, 1245, 1413, 1537, 1969, 2218, 2400],
    lines: [
      {
        bbox: { y0: 89, y1: 113 },
        words: words(
          [
            ["ITAJAI", 20, 45],
            ["SC", 85],
            ["R$", 2230],
            ["23.800,00", 2300, 70],
          ],
          95,
        ),
      },
      {
        bbox: { y0: 119, y1: 153 },
        words: words(
          [
            ["ITAJAISC", 30, 60],
            ["[ITAJAI", 160, 55],
            ["SCX", 230],
            ["CAMPO", 300],
            ["GRANDE", 390],
            ["MT", 470],
            ["07/12E08/12", 870, 110],
            ["|MAGNUM", 1040, 90],
            ["PNEUS", 1145, 70],
            ["R$17.900,00", 1290, 85],
            ["13:30", 1450, 45],
            ["caRLOSAUGUSTOGALO", 1600, 155],
            ["RYV4B37/SXJI7H36", 2010, 150],
            ["R$", 2220],
            ["13.500,00", 2300, 70],
          ],
          130,
        ),
      },
    ],
    headerLines: [
      {
        text: "ORIGEM — [DESTINO NÚ | ENTREGA |CuENTE o cc | FRETECTE |HORARIO|MOTORISTA | | | plACAas = = |VALORFF",
        bbox: { y0: 46, y1: 80 },
        words: words(
          [
            ["ORIGEM", 30, 45],
            ["—", 112],
            ["[DESTINO", 140, 117],
            ["NÚ", 404],
            ["|", 810],
            ["ENTREGA", 870, 115],
            ["|CuENTE", 1024, 115],
            ["o", 1150, 20],
            ["cc", 1185, 26],
            ["|", 1235],
            ["FRETECTE", 1280, 103],
            ["|HORARIO|MOTORISTA", 1413, 276],
            ["|", 1817],
            ["|", 1927],
            ["|", 1960],
            ["plACAas", 1980, 95],
            ["=", 2100],
            ["=", 2145],
            ["|VALORFF", 2210, 120],
          ],
          55,
        ),
      },
    ],
    referenceText: "SEXTA-FEIRA 04/12",
  });

  assert.equal(rows.length, 2);
  assert.equal(rows[0].origin, "ITAJAI SC");
  assert.equal(rows[0].freight, "R$ 23.800,00");
  assert.equal(rows[1].driver, "caRLOSAUGUSTOGALO");
  assert.equal(rows[1].client, "MAGNUM PNEUS");
  assert.equal(rows[1].destination, "CAMPO GRANDE MT");
  assert.equal(rows[1].freight, "R$ 13.500,00");
});

test("groups separated OCR lines inside each horizontal table row", () => {
  const rows = extractRows({
    columnBoundaries,
    rowBoundaries: [0, 20, 60, 100],
    headerLines: [
      {
        bbox: { y0: 0, y1: 20 },
        words: words(
          [
            ["ORIGEM", 5],
            ["DESTINO", 85],
            ["ENTREGA", 450],
            ["CLIENTE", 570],
            ["MOTORISTA", 840],
            ["VALOR", 1215],
            ["FF", 1250],
          ],
          5,
        ),
      },
    ],
    lines: [
      {
        bbox: { y0: 25, y1: 35 },
        words: words(
          [
            ["ITAJAI", 5],
            ["CAMPO", 85],
            ["MAGNUM", 570],
            ["CARLOS", 840],
          ],
          25,
        ),
      },
      {
        bbox: { y0: 40, y1: 50 },
        words: words(
          [
            ["07/12", 450],
            ["PNEUS", 625],
            ["GALO", 890],
            ["R$", 1215],
            ["13.500,00", 1240, 38],
          ],
          40,
        ),
      },
      {
        bbox: { y0: 70, y1: 80 },
        words: words([["GASPAR", 5], ["R$", 1215], ["5.000,00", 1240, 38]], 70),
      },
    ],
  });

  assert.equal(rows.length, 2);
  assert.equal(rows[0].origin, "ITAJAI");
  assert.equal(rows[0].client, "MAGNUM PNEUS");
  assert.equal(rows[0].schedule, "07/12");
  assert.equal(rows[0].driver, "CARLOS GALO");
  assert.equal(rows[0].freight, "R$ 13.500,00");
  assert.equal(rows[1].origin, "GASPAR");
  assert.equal(rows[1].freight, "R$ 5.000,00");
});

test("formats the requested message without adding unrelated fields", () => {
  const message = formatMessage({
    driver: "CARLOS AUGUSTO GALO",
    origin: "ITAJAI SC",
    client: "MAGNUM PNEUS",
    destination: "CAMPO GRANDE MT + VARZEA GRANDE MT",
    pickup: "SEXTA-FEIRA 04/12",
    schedule: "07/12 E 08/12",
    freight: "R$ 13.500,00",
  });

  assert.equal(
    message,
    [
      "CARLOS AUGUSTO GALO",
      "",
      "PROGRAMAÇÃO CARREGAMENTO:",
      "",
      "🏗️ Origem: ITAJAI SC MAGNUM PNEUS",
      "🏗️ Destino: CAMPO GRANDE MT + VARZEA GRANDE MT",
      "📅 Coleta: SEXTA-FEIRA 04/12",
      "📅 Agenda: 07/12 E 08/12",
      "FRETE: R$ 13.500,00",
      "",
      "LIBARDO TRANSPORTES",
    ].join("\n"),
  );
  assert.doesNotMatch(message, /maps\.app\.goo\.gl/);
});

test("takes the Valor FF amount when OCR text contains another freight", () => {
  assert.equal(
    formatFreight("R$ 17.900,00 | R$ 13.500,00"),
    "R$ 13.500,00",
  );
});

test("parses a pasted table using Valor FF and the weekday reference", () => {
  const rows = extractRows({
    text: [
      "SEXTA-FEIRA 04/12",
      "Motorista\tOrigem\tCliente\tDestino\tEntrega\tValor FF",
      "CARLOS AUGUSTO GALO\tITAJAI SC\tMAGNUM PNEUS\tITAJAI SC X CAMPO GRANDE MT X VARZEA GRANDE MT\t07/12 E 08/12\tR$ 13.500,00",
      "ANA SILVA\tITAJAI SC\tMAGNUM PNEUS\tCUIABA MT\t07/12\tR$ 8.000,00",
    ].join("\n"),
  });

  assert.equal(rows.length, 2);
  assert.equal(rows[0].pickup, "SEXTA-FEIRA 04/12");
  assert.equal(rows[0].destination, "CAMPO GRANDE MT X VARZEA GRANDE MT");
  assert.equal(rows[1].destination, "CUIABA MT");
  assert.match(formatMessage(rows[0]), /Origem: ITAJAI SC MAGNUM PNEUS/);
  assert.match(formatMessage(rows[0]), /FRETE: R\$ 13\.500,00/);
});

test("does not treat a generic Frete CTE column as Valor FF", () => {
  const rows = extractRows({
    text: "Motorista\tOrigem\tCliente\tDestino\tEntrega\tFrete CTE\nAna\tItajai\tMagnum\tCampo\t07/12\t17.900,00",
  });

  assert.deepEqual(rows, []);
});

test("matches a client to its location and includes the INGA IMPORTS observation", () => {
  const west = findLocationLink("WEST", DEFAULT_LOCATION_LINKS);
  assert.equal(west.url, "https://maps.app.goo.gl/W1ZkC5n9prAkr3KCA");

  const inga = findLocationLink("INGA IMPORTS", DEFAULT_LOCATION_LINKS);
  assert.equal(inga.url, "https://maps.app.goo.gl/vaQjifK4QHBW8ZBH6");
  assert.equal(inga.observation, "Passar por dentro do pátio do posto");
});

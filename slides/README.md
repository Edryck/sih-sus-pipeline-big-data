# Brazil Health Data Intelligence

Apresentação 3D interativa (Three.js + GSAP + Chart.js) sobre o pipeline de Big Data das internações hospitalares do SUS.

## Abrir

- Direto: abra `index.html` no navegador (o bundle `dist/app.js` funciona via `file://`).
- Servidor local: `npm run serve` e acesse `http://localhost:8080`.
- Cena específica: acrescente `#N` à URL (ex.: `index.html#10`).

## Controles

| Tecla | Ação |
|---|---|
| → / PageDown | próxima cena |
| ← / PageUp | cena anterior |
| Espaço | pausar / retomar |
| A | modo automático |
| M | menu de cenas |
| F | tela cheia |
| Esc | fechar menu |
| 1–9, 0 | ir para a cena 1–10 |
| Home / End | primeira / última cena |

Nas cenas 7, 10, 11 e 12 é possível arrastar para orbitar. Na cena 10, clique numa estação ou aba (↑ ↓ trocam o experimento).

## Desenvolvimento

```
npm install
npm run build
npm run watch
```

O código-fonte fica em `js/` (cenas em `js/scenes/`). Os números exibidos vêm de `js/data/projectData.js` e `js/data/benchmarkData.js`, extraídos de `warehouse/resultados`, `benchmarks/resultados.csv` e do relatório do repositório.

# Diagram fixture sources

Fetched on 2026-12-03 from the official Mermaid repository. Rendered docs live at
`https://mermaid.js.org/syntax/flowchart.html`; the exact text was read from the
documentation source below.

Canonical source file (raw):
`https://raw.githubusercontent.com/mermaid-js/mermaid/develop/packages/mermaid/src/docs/syntax/flowchart.md`

| Fixture | Exact source | Covers |
|---|---|---|
| `01-links.mmd` | `https://mermaid.js.org/syntax/flowchart.html#chaining-of-links` (source lines 770-773) | Chained edges, inline `-- text -->` labels |
| `02-subgraphs.mmd` | `https://mermaid.js.org/syntax/flowchart.html#subgraphs` (source lines 1013-1025) | Three `subgraph`/`end` groups and cross-group edges |
| `03-subgraph-id.mmd` | `https://mermaid.js.org/syntax/flowchart.html#subgraphs` (source lines 1029-1035) | Explicit subgraph id with `subgraph ide1 [one]` |
| `04-node-shapes.mmd` | `https://mermaid.js.org/syntax/flowchart.html#a-node-with-text` (line 51); `#a-node-with-round-edges` (183); `#a-node-in-a-subroutine-shape` (197); `#a-node-in-a-cylindrical-shape` (204); `#a-node-in-the-form-of-a-circle` (211); `#a-node-in-an-asymmetric-shape` (218); `#a-node-rhombus` (227) | All supported shapes: rectangle, rounded, subroutine, cylinder, circle, flag, diamond |
| `05-node-styling.mmd` | `https://mermaid.js.org/syntax/flowchart.html#styling-a-node` (source lines 1340-1345) | `style` statements are ignored while parsing structure |

`04-node-shapes.mmd` is assembled from the seven exact snippets listed above. Only
the node ids were changed (`id1` to a unique descriptive id per snippet) so one
fixture can hold every shape; labels and shape delimiters are verbatim.

`06-layering.mmd` is authored for this repository, not fetched. It follows the
documented `class` and `classDef` syntax from
`https://mermaid.js.org/syntax/flowchart.html#classes` and the `subgraph` syntax
above. It exists to exercise class storage, ignored directives (`classDef`,
`style`, `linkStyle`, `click`), comments, and the layering validator.

`06-layering.png` is a crisp local diagram render (Pillow / DejaVu Sans) of
`06-layering.mmd` used as the Preset 2 VLM preview image in the Web UI.

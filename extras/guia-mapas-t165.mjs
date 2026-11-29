// A fixed guide, not a calculator: how to roll T16.5 maps for currency, with the stash search filters ready to copy.
export const title = 'Guia: rolar mapas T16.5';
export const order = 90;
export const group = 'Guias';

// stash search filters, exactly as the game expects them (two quoted terms = both must match)
const CUR90 = '"cy:.*(9.|\\d..)%"', CUR130 = '"cy:.*(1[3-9].|[2-9]..)%"', RAR70 = '"m rar.*([7-9].|\\d..)%"';

const rows = [
  ['1', 'Role mapas raros T16.5 com Chaos Orb e separe os que têm 90% ou mais de currency.', CUR90],
  ['2', 'Entre esses, ache primeiro os que não têm sufixo de currency e ponha em uma aba nova. Neles dá para rolar Mirage ou Wildwood antes e usar Exalted Orb depois, com chance de ficar com 3 mods de currency.', `"!' m|^deb|teo" ${CUR90}`],
  ['3', 'Ponha o resto dos mapas de 90% ou mais em outra aba e use Exalted Orb em todos.', CUR90],
  ['4', 'Filtre por 130% ou mais de currency e procure os de 2 prefixos de currency que também possam ter um sufixo de currency.', CUR130],
  ['5', 'Esses são os mapas que valem Originator Exalted Orb: use até sair Mirage ou Wildwood (os de Wildwood dá para revender).', '"Mirage|wildwood"'],
  ['6', 'Se o mapa de Wildwood não vender bem acima de um mapa de 2 prefixos de currency, role direto só para Mirage.', '"Mirage"'],
  ['Venda 1', 'O resto é para revender. Do mais caro para o mais barato: 130% ou mais de currency com 70% ou mais de raridade.', `${RAR70} ${CUR130}`],
  ['Venda 2', '130% ou mais de currency.', CUR130],
  ['Venda 3', '90% ou mais de currency com 70% ou mais de raridade.', `${RAR70} ${CUR90}`],
  ['Venda 4', '90% ou mais de currency.', CUR90],
].map(([step, what, regex], ord) => ({ ord, step, what, regex }));

export async function load() {
  return {
    note: 'Passo a passo para rolar mapas raros T16.5 atrás de mods de currency. Clique em um filtro para copiar e cole na busca do stash. O filtro do passo 2 foi transcrito de uma imagem e o sinal logo depois do "!" pode não estar exato: teste no jogo antes de confiar nele. Guia trazido de fora, não testado por nós.',
    defaultSort: { key: 'ord', dir: 'asc' },
    columns: [
      { key: 'step', label: 'Passo', type: 'text' },
      { key: 'what', label: 'O que fazer', type: 'text' },
      { key: 'regex', label: 'Filtro do stash', type: 'copy' },
    ],
    rows,
  };
}

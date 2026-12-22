/**
 * Janelas do editor: Verificar fluxo, Ajuda e Modelos guardados no dispositivo.
 */
import { locale, tr } from '../../app/i18n';
import type { EditorStore } from '../../app/editorStore';
import { ENTITY_PICTURES, FLOW_BLOCKS, type Model } from '../../engine';
import { blockHelp, functionGroups, propHelp } from '../../app/helpTexts';
import { LIBRARY_FILE, libraryFromFile, libraryToFile, mergeLibraries } from '../../app/modelLibrary';
import { esc } from '../util';

export function openModal(title: string, cls = ''): { box: HTMLElement; body: HTMLElement; close: () => void } {
  document.querySelector('.dlg')?.remove();
  const modal = document.createElement('div');
  modal.className = 'dlg';
  modal.innerHTML = `<div class="modal-box ${cls}" role="dialog" aria-label="${esc(title)}">
    <div class="modal-head"><strong>${esc(title)}</strong><button type="button" class="icon-btn small" data-close aria-label="Fechar">✕</button></div>
    <div class="modal-body"></div></div>`;
  const close = () => {
    modal.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  modal.addEventListener('click', (e) => {
    if (e.target === modal || (e.target as HTMLElement).closest('[data-close]')) close();
  });
  document.body.append(modal);
  return { box: modal.querySelector('.modal-box')!, body: modal.querySelector('.modal-body')!, close };
}

// ---------- Ajuda ----------

export function openHelp(): void {
  const { body } = openModal('Ajuda', 'wide');
  const blocks = FLOW_BLOCKS.map((b) => {
    const props = Object.entries(b.properties ?? {})
      .map(([k, p]) => `<li><strong>${esc(p.label ?? k)}</strong>: ${esc(propHelp([b.name], k, p))}</li>`)
      .join('');
    return `<details><summary>${esc(b.icon ?? '')} ${esc(b.label ?? b.name)}</summary><p>${esc(blockHelp(b.name, b.description))}</p>${props ? `<ul>${props}</ul>` : ''}</details>`;
  }).join('');
  const funcs = functionGroups()
    .map((g) => `<tr class="group"><th colspan="2">${esc(g.title)}</th></tr>${g.items.map((f) => `<tr><td><code>${esc(f.use)}</code></td><td>${esc(f.text)}</td></tr>`).join('')}`)
    .join('');
  body.innerHTML = `
    <div class="help">
      <details open><summary>Primeiros passos</summary>
        <ol>
          <li>Arraste blocos da paleta "Fluxo do processo" para a tela (ou toque para acrescentar). Um fluxo começa num <strong>Criar</strong> e acaba num <strong>Eliminar</strong>.</li>
          <li>Com o dedo: arraste o bloco para fora da paleta, ou mantenha-o premido e arraste. Com a <strong>ligação automática</strong> (Definições), cada bloco novo liga-se à saída livre do bloco selecionado ou do último acrescentado.</li>
          <li><strong>Duplo clique</strong> (ou duplo toque) num bloco ou numa ligação mostra o botão Apagar. Também pode usar a tecla Delete.</li>
          <li>Para selecionar vários blocos: Shift + clique, Shift + arrastar na tela, ou o botão <strong>⬚ Selecionar</strong> (no iPad e no iPhone). Depois pode alinhá-los, movê-los juntos, apagá-los ou duplicá-los (⌘D).</li>
          <li>Ligue os blocos puxando do círculo de saída para o bloco seguinte. Cada saída tem uma só ligação; o <strong>Decidir</strong> tem uma saída por ramo e o Senão. Largar um bloco ainda sem ligações em cima de uma ligação insere-o no meio.</li>
          <li>Escolha um bloco para editar as propriedades. Os campos aceitam números e expressões; o botão <strong>ƒx</strong> ajuda a escrevê-las.</li>
          <li>No separador <strong>Modelo</strong> ficam o nome do modelo, os parâmetros, recursos, variáveis globais e atributos. ${tr('A capacidade de um recurso e o valor inicial de uma variável ou de um atributo podem ser um número ou uma função: a do recurso e a da variável são calculadas no início de cada réplica, a do atributo quando cada entidade é criada.', 'The capacity of a resource and the initial value of a variable or attribute can be a number or a function: resources and variables are computed at the start of each replication, an attribute when each entity is created.')}</li>
          <li><strong>Verificar fluxo</strong> aponta os erros e mostra o percurso das primeiras entidades. Depois, <strong>▶ Correr</strong> faz as réplicas.</li>
        </ol>
        <p>Atalhos: ⌘/Ctrl+Z desfazer, ⇧⌘Z refazer, ⌘C/⌘V copiar e colar, ⌘D duplicar, Delete apagar.</p>
      </details>
      <details><summary>Blocos do fluxo do processo</summary>${blocks}</details>
      <details><summary>Funções das expressões</summary>
        <p>Também: <code>TNOW</code> (tempo atual), <code>createTime</code>, <code>entityType</code>, parâmetros, variáveis e atributos pelo nome; operadores + − * / ^ %, comparações == &lt;&gt; &lt; &lt;= &gt; &gt;=, and, or, not. As filas chamam-se <code>Fila_&lt;bloco&gt;</code> (no Sincronizar, <code>Fila_&lt;bloco&gt;_1</code>, <code>_2</code>…).</p>
        <p>${tr(
          `Todas as entidades têm o atributo <code>Figura</code>, com o número da cor com que aparecem na animação (${ENTITY_PICTURES.map((p) => `${p.id} ${p.name.toLowerCase()}`).join(', ')}; nascem com 1). Muda-se no bloco Atribuir, com uma cor da lista ou com uma expressão; valores fora de 1 a 8 dão a volta (9 = 1).`,
          `Every entity has the <code>Figura</code> (picture) attribute, with the number of the colour it shows in the animation (${ENTITY_PICTURES.map((p) => `${p.id} ${p.nameEn.toLowerCase()}`).join(', ')}; it starts as 1). Change it in the Assign block, with a colour from the list or with an expression; values outside 1 to 8 wrap around (9 = 1).`,
        )}</p>
        <table class="results compact"><tbody>${funcs}</tbody></table>
      </details>
      <details><summary>${tr('Experiências e Decisão autónoma', 'Experiments and Autonomous decision')}</summary>
        <p>${tr(
          '<strong>Experiências</strong> é a forma tradicional: escolha os parâmetros a variar, escreva os cenários e simule-os todos com as mesmas sementes. Depois compare-os (t emparelhado com Bonferroni), veja os gráficos com os intervalos de confiança e decida: diga que valor é mau e que valor é bom em cada indicador, dê-lhes pesos (escritos ou calculados pelo AHP, comparando-os dois a dois) e a app ordena os cenários e avisa quando os primeiros não se distinguem estatisticamente.',
          '<strong>Experiments</strong> is the traditional way: choose the parameters to vary, write the scenarios and simulate them all with the same seeds. Then compare them (paired t with Bonferroni), look at the charts with the confidence intervals and decide: say which value is bad and which is good for each indicator, give them weights (typed or computed by AHP, comparing them in pairs) and the app ranks the scenarios and warns when the first ones are not statistically distinguishable.',
        )}</p>
        <p>${tr(
          '<strong>Decisão autónoma</strong> é a abordagem integrada: define o problema (parâmetros, objetivo e restrições) e o desenho inicial, e a app gera os cenários (hipercubo latino), procura os melhores com kriging estocástico e melhoria esperada e escolhe o melhor com garantia estatística (KN ou OCBA). No passo 2 escolhe-se como avançar: o <strong>Processo autónomo</strong> faz tudo seguido; no <strong>Processo passo-a-passo</strong> só o botão do passo seguinte está disponível, e a barra do topo mostra o que já foi feito e o que vem a seguir. Durante a análise o problema e o desenho ficam bloqueados; para os mudar, use <strong>Reiniciar processo de análise</strong>, que apaga os resultados e mantém as definições. O Relatório de progresso (ao lado do passo 2 em ecrãs largos, por baixo dele nos outros) explica cada parte enquanto corre: o que está a fazer, porquê e o que concluiu, e termina com a conclusão final e a sua justificação.',
          '<strong>Autonomous decision</strong> is the integrated approach: you define the problem (parameters, objective and constraints) and the initial design, and the app generates the scenarios (Latin hypercube), searches for the best with stochastic kriging and expected improvement and picks the best with a statistical guarantee (KN or OCBA). In step 2 you choose how to proceed: the <strong>Autonomous process</strong> does it all in one go; in the <strong>Step-by-step process</strong> only the button of the next step is available, and the bar at the top shows what is done and what comes next. During the analysis the problem and the design are locked; to change them, use <strong>Restart analysis process</strong>, which deletes the results and keeps the settings. The Progress report (next to step 2 on wide screens, below it on others) explains each part as it runs: what it is doing, why and what it concluded, and ends with the final conclusion and its justification.',
        )}</p>
      </details>
      <details><summary>${tr('Números aleatórios', 'Random numbers')}</summary>
        <p>${tr(
          'Cada fonte de aleatoriedade tem o seu próprio stream de números aleatórios (gerador MRG32k3a): o tempo entre chegadas de cada Criar, o tempo de processamento de cada posto, cada Decidir, cada escolha de saída por peso e cada Atribuir com valores aleatórios. O stream é escolhido pelo nome do bloco e da fonte, por isso não muda quando se acrescentam ou apagam blocos. Cada réplica usa o seu substream. Assim, cenários diferentes usam os mesmos números em cada fonte e a comparação é justa (números aleatórios comuns).',
          'Each source of randomness has its own random number stream (MRG32k3a generator): the time between arrivals of each Create, the processing time of each station, each Decide, each weighted output choice and each Assign with random values. The stream is chosen by the name of the block and of the source, so it does not change when blocks are added or deleted. Each replication uses its own substream. This way, different scenarios use the same numbers in each source and the comparison is fair (common random numbers).',
        )}</p>
      </details>
      <details><summary>Ler os resultados</summary>
        <p>Cada estatística é a média das réplicas, com o intervalo de confiança (± meia amplitude, t de Student). As estatísticas só contam a partir do fim do aquecimento.</p>
        <ul>
          <li><strong>Sistema</strong>: tempo em sistema, entidades no sistema, saídas e débito.</li>
          <li><strong>Fila_X</strong>: número médio e máximo, tempo médio e máximo na fila, entradas.</li>
          <li><strong>Recurso</strong>: utilização e número médio de ocupados.</li>
          <li><strong>Tipo_X</strong>: as mesmas medidas por tipo de entidade (quando há vários).</li>
          <li>Estatísticas do bloco Registar: média, desvio-padrão, mínimo, máximo e observações, ou contagem.</li>
        </ul>
      </details>
      <details><summary>Método de Welch (aquecimento)</summary>
        <p>No separador Gráficos, cada ponto é a média de um intervalo de tempo, calculada em cada réplica. A linha azul é a média das réplicas; a laranja é a média móvel de Welch com janela w (para os primeiros pontos usa uma janela simétrica menor). Aumente w até a linha ficar suave e escolha como aquecimento o instante a partir do qual ela estabiliza. A linha tracejada marca o aquecimento atual.</p>
      </details>
    </div>`;
}

// ---------- Modelos guardados ----------

const LIB_KEY = 'r4des.models';
type Saved = Record<string, { savedAt: string; model: Model }>;

function readSaved(): Saved {
  try {
    return JSON.parse(localStorage.getItem(LIB_KEY) ?? '{}') as Saved;
  } catch {
    return {};
  }
}

export function openModels(store: EditorStore, onLoad: () => void, onMessage: (m: string, err?: boolean) => void): void {
  const { body, close } = openModal('Modelos guardados neste dispositivo');
  const render = () => {
    const saved = readSaved();
    const names = Object.keys(saved).sort((a, b) => saved[b].savedAt.localeCompare(saved[a].savedAt));
    body.innerHTML = `
      <div class="check-bar"><input data-f="name" value="${esc(store.model.name)}" aria-label="Nome" style="flex:1">
        <button type="button" class="btn primary" data-f="save">Guardar o modelo atual</button></div>
      ${names.length ? `<ul class="model-list">${names
        .map(
          (n) => `<li><span><strong>${esc(n)}</strong><br><span class="muted small">${esc(new Date(saved[n].savedAt).toLocaleString(locale()))} · ${saved[n].model.objects.length} ${tr('blocos', 'blocks')}</span></span>
          <span><button type="button" class="btn" data-open="${esc(n)}">Abrir</button> <button type="button" class="btn danger" data-del="${esc(n)}">Apagar</button></span></li>`,
        )
        .join('')}</ul>` : '<p class="muted small">Ainda não há modelos guardados.</p>'}
      <p class="muted small">Ficam guardados no browser deste dispositivo. Para levar um modelo para outro sítio, use "Guardar" na barra (ficheiro .json).</p>
      <h4>iCloud</h4>
      <div class="row-btns"><button type="button" class="btn" data-f="icloud-save">Guardar todos no iCloud</button>
        <button type="button" class="btn" data-f="icloud-open">Abrir do iCloud</button>
        <input type="file" accept=".json,application/json" data-f="icloud-file" hidden></div>
      <p class="muted small">"Guardar todos" cria o ficheiro "${LIBRARY_FILE}": no iPad ou iPhone escolha Guardar em Ficheiros › iCloud Drive (e, se já existir, Substituir; apague cópias "… 2.json"). No Mac fica nas Transferências; mova-o para o iCloud Drive. "Abrir do iCloud" junta os modelos do ficheiro aos deste dispositivo e fica com a versão mais recente de cada um, sem apagar nada.</p>`;
    body.querySelector('[data-f=save]')!.addEventListener('click', () => {
      const name = body.querySelector<HTMLInputElement>('[data-f=name]')!.value.trim() || store.model.name;
      const s = readSaved();
      const model = { ...JSON.parse(JSON.stringify(store.model)), name } as Model;
      s[name] = { savedAt: new Date().toISOString(), model };
      localStorage.setItem(LIB_KEY, JSON.stringify(s));
      if (store.model.name !== name) store.edit((m) => void (m.name = name));
      onMessage(`Guardado: ${name}`);
      render();
    });
    body.querySelector('[data-f=icloud-save]')!.addEventListener('click', async () => {
      const text = libraryToFile(readSaved());
      const file = new File([text], LIBRARY_FILE, { type: 'application/json' });
      const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
      if (nav.canShare?.({ files: [file] }) && /iPad|iPhone|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document) {
        try {
          await navigator.share({ files: [file], title: LIBRARY_FILE });
          return;
        } catch (e) {
          if ((e as Error).name === 'AbortError') return;
        }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = LIBRARY_FILE;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    const fileIn = body.querySelector<HTMLInputElement>('[data-f=icloud-file]')!;
    body.querySelector('[data-f=icloud-open]')!.addEventListener('click', () => fileIn.click());
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files?.[0];
      if (!f) return;
      try {
        const { merged, added, updated } = mergeLibraries(readSaved(), libraryFromFile(await f.text()));
        localStorage.setItem(LIB_KEY, JSON.stringify(merged));
        onMessage(`${added} modelo(s) novo(s) e ${updated} atualizado(s) a partir de ${f.name}.`);
        render();
      } catch (e) {
        onMessage(`Não foi possível ler o ficheiro: ${(e as Error).message}`, true);
      }
    });
    body.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((b) =>
      b.addEventListener('click', () => {
        const e = readSaved()[b.dataset.open!];
        if (!e) return;
        store.load(e.model);
        onLoad();
        onMessage(`Aberto: ${b.dataset.open}`);
        close();
      }),
    );
    body.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((b) =>
      b.addEventListener('click', () => {
        const s = readSaved();
        delete s[b.dataset.del!];
        localStorage.setItem(LIB_KEY, JSON.stringify(s));
        render();
      }),
    );
  };
  render();
}


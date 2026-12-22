# Histórico de versões

Formato das versões: vX.Y.Z. Sobe sempre o último número (0.0.1 … 0.0.9);
depois do 9 passa a 0 e sobe o número à esquerda (0.0.9 → 0.1.0 … 0.9.9 → 1.0.0).

## v0.3.9 · 2026-12-22

- Experiências, Cenários: o cenário **Base** também pode subir e descer na lista, como os outros. Continua a ser a referência por omissão, esteja onde estiver.
- Experiências: a **semente** por defeito passa de 1 para 12345. Só muda nas experiências em que não se escolheu outra; as que já tinham resultados com a semente 1 por defeito pedem nova simulação.
- Experiências, Decisão: novo quadro no fim, **Como se chegou a esta decisão**, que explica passo a passo, com os números da experiência, o caminho desde a simulação até à recomendação: critérios, pesos, notas, pontuações, teste estatístico e decisão final.

## v0.3.8 · 2026-12-22

- Construtor de expressões: em Filas e em Recursos, as **funções** ficam separadas dos nomes que existem no modelo (**Filas do modelo** e **Recursos do modelo**).
- No fundo aparece sempre a explicação da função, operador ou nome em que se tocou, ou daquele onde está o cursor na expressão. Com o rato, basta passar por cima. Substitui a dica anterior, que não servia no iPhone e no iPad.
- A expressão, a explicação e os botões ficam sempre à vista; só a lista desliza. No iPhone deitado, a lista passa para a direita.
- Tocar num operador depois de uma função de filas ou de recursos escreve-o a seguir ao parêntese, por exemplo `NRL(Caixa) + `.

## v0.3.7 · 2026-12-22

- Painel Modelo: a **capacidade dos recursos** passa a ter o construtor de expressões (ƒx), como as variáveis e os atributos. A função é calculada uma vez, no início de cada réplica, e a capacidade fica fixa até ao fim dessa réplica.
- A capacidade pode usar parâmetros, variáveis, capacidades de outros recursos e funções aleatórias (antes, uma função aleatória dava erro ao correr). Não pode usar atributos, que são de cada entidade. Para ter unidades inteiras, use `round()`, por exemplo `round(UNIF(1, 5))`.
- Se a capacidade calculada for negativa ou não for um número, a simulação pára e indica o recurso e o valor.
- Corrigido no construtor de expressões: tocar numa segunda função ou valor apagava o que já estava escrito. Agora insere no sítio do cursor, e dentro dos parênteses da função anterior.

## v0.3.6 · 2026-12-22

- Painel Modelo: os parâmetros deixam de ter **mínimo** e **máximo**. O intervalo a experimentar define-se só na **Decisão autónoma**, no passo 1, onde se escolhe o que variar.
- Nos modelos já existentes, os limites passam automaticamente para a Decisão autónoma, e os parâmetros que já estavam escolhidos para variar continuam escolhidos.
- Decisão autónoma: ao escolher um parâmetro ainda sem intervalo, a app sugere de metade ao dobro do valor atual. Ao deixar de o escolher, o intervalo fica guardado.
- Os parâmetros novos são criados com **só valores inteiros** ligado. Ao escrever um valor com casas decimais, a opção desliga-se e a app avisa. Mudar a opção no Modelo atualiza também a Decisão autónoma.
- Corrigido: mudar o nome de um parâmetro, ou apagá-lo, passa a atualizar também os parâmetros a variar na Decisão autónoma (antes ficava um erro sem forma de o resolver).

## v0.3.5 · 2026-12-22

- Experiências: o AHP passa a servir só para calcular os pesos dos indicadores. O separador AHP desaparece; as comparações dois a dois ficam no separador **Decisão**, como alternativa a escrever os pesos.
- AHP com a escala completa de 1 a 9 (antes 1, 5 e 9). Em cada par escolhe-se o indicador mais importante e depois quanto. Se as comparações se contradizem, a app indica qual rever primeiro.
- Um único ranking de cenários, no separador Decisão.
- A nota de cada indicador passa a ser dada entre um valor **mau** e um valor **bom** definidos pelo utilizador, e não entre o pior e o melhor cenário. Uma diferença pequena vale poucos pontos, e acrescentar um cenário não muda a pontuação dos outros. A app sugere valores iniciais, de zero ao dobro do cenário de referência.
- O ranking avisa quando o primeiro não se distingue estatisticamente dos seguintes (t emparelhado com Bonferroni sobre a pontuação de cada réplica).
- Cenários sem valor em algum dos indicadores ficam fora do ranking, com aviso.
- Nas experiências já guardadas mantêm-se os indicadores, os pesos e as comparações; falta preencher os valores mau e bom (há um botão que os sugere).

## v0.3.4 · 2026-12-22

- Definições: novo separador **Ajuda**, com uma breve descrição do funcionamento de cada bloco e do que faz cada função, valor e operador do construtor de expressões. As opções que já existiam ficam no separador Geral.
- Clicar no título de uma propriedade abre uma pequena pop-up que explica o que ela representa. Funciona nas Propriedades de blocos e ligações, no painel Modelo e no editor de tipos. Os títulos com ajuda têm um sublinhado a pontilhado. Fecha-se com outro clique no título, clicando fora, no ✕ ou com Esc.
- Clicar no título já não põe o cursor no campo nem muda a caixa "só valores inteiros": para isso, toque no próprio campo ou na caixa.
- Painel Modelo: os campos dos parâmetros, recursos, variáveis e atributos passam a ter todos título.
- A janela Ajuda da barra usa os mesmos textos e descreve todas as propriedades de cada bloco.
- Corrigido: o operador `<>` (diferente de) do construtor de expressões dava erro; agora funciona, tal como `!=`.

## v0.3.3 · 2026-12-22

- Painel Modelo: o valor inicial das variáveis e dos atributos pode ser uma função, escrita no campo ou com o construtor ƒx (ex.: `UNIF(1, 5)`, `NumeroCaixas * 2`). A da variável é calculada uma vez, no início de cada réplica; a do atributo é calculada para cada entidade, quando é criada.
- As funções podem usar parâmetros, variáveis e capacidades, e as dos atributos também outros atributos, o tempo e o estado das filas. A ordem de cálculo é automática. A app avisa quando há um nome desconhecido, quando uma variável usa um atributo ou quando os valores dependem uns dos outros em círculo.
- Cada função aleatória tem o seu próprio stream de números aleatórios. Os resultados dos modelos existentes não mudam.
- Construtor de expressões: a secção Valores está separada em **Modelo** (TNOW e parâmetros), **Variáveis** e **Atributos**.
- Mudar o nome de um parâmetro, variável ou atributo atualiza também as expressões que o usam, incluindo capacidades e valores iniciais, e "Usado em" passa a contar com elas.
- Experiências: os cenários aceitam uma função no valor inicial de uma variável.

## v0.3.2 · 2026-12-22

- "Otimização" passa a chamar-se **Decisão autónoma** (botão da barra, janela e ajuda).
- No passo 2, "Analisar tudo" dá lugar a dois botões: **Processo autónomo** (faz tudo seguido até à recomendação) e **Processo passo-a-passo** (gera o desenho e pára; depois avança um passo de cada vez).
- Processo guiado: em cada momento só está disponível o botão do passo seguinte; os dos passos já feitos e dos que ainda não chegaram ficam desativados. Cada passo mostra se está concluído, se é o seguinte, se está a correr ou a aguardar.
- Barra fixa no topo com os cinco passos, o que fazer a seguir (tocar num passo leva até ele) e, enquanto corre, o progresso e o botão Interromper.
- Novo botão **Reiniciar processo de análise**: apaga os resultados e o relatório e mantém o problema e as definições. Pede confirmação quando já há simulações feitas.
- Durante a análise, o problema e o desenho ficam bloqueados. Antes, mudar um campo apagava os resultados sem avisar.
- A escolha do melhor (passo 5) passa a exigir o ciclo sequencial (passo 4). No fim pode repetir-se só a escolha, mudando o método ou outra definição desse passo.
- Se o processo autónomo for interrompido, o que está feito fica e pode continuar-se passo-a-passo. Se o modelo mudar a meio da análise, a app avisa e pede para reiniciar.

## v0.3.1 · 2026-12-21

- Relatório de progresso da Otimização: a conclusão final termina com o tempo decorrido total e o tempo de cada etapa (problema, desenho, simulação, ciclo sequencial e escolha). O total é a soma das etapas, por isso não conta as pausas quando se seguem os passos à mão. Os tempos também vão no relatório exportado.

## v0.3.0 · 2026-12-21

- Otimização: novo "Relatório de progresso". Para cada parte do processo (problema, desenho em hipercubo latino, simulação dos cenários, ciclo sequencial com kriging e melhoria esperada, escolha do melhor com KN ou OCBA) mostra o que está a ser feito nesse momento, porquê, e a conclusão quando termina. O ciclo sequencial acrescenta uma linha por iteração e a escolha mostra as réplicas em curso.
- O relatório termina com a conclusão final (o cenário recomendado) e a sua justificação: quantos cenários foram vistos, a garantia estatística da escolha, a distância ao 2.º melhor (e se são equivalentes na prática), o que muda em relação aos valores atuais do modelo e um aviso quando um parâmetro fica no limite do intervalo.
- Em ecrãs largos o relatório ocupa a coluna à direita do passo 2, com a mesma altura e deslizamento próprio, e segue o que está a acontecer (deixa de seguir se subir para ler). Em ecrãs mais estreitos (iPad, iPhone) aparece por baixo do passo 2. Também funciona quando se seguem os passos à mão. Botão "Exportar" guarda o relatório em texto.

## v0.2.9 · 2026-12-21

- Definições › Editor: nova opção "Esconder o painel de propriedades automaticamente" (ligada por omissão, como até agora). Desligada, o painel da direita fica sempre aberto: mostra as Propriedades do bloco ou ligação selecionado e, quando nada está selecionado, o Modelo. Tocar numa zona vazia já não o fecha; fecha-se no ✕ e volta a abrir ao selecionar um bloco ou tocar em "Modelo". A mudança tem efeito logo, sem recarregar.

## v0.2.8 · 2026-12-21

- Correr: quando nenhuma entidade sai nem fica no sistema depois do aquecimento, aparece um aviso a laranja. Acontece, por exemplo, com um Criar com "Máximo de chegadas" pequeno: as entidades entram e saem todas antes do fim do aquecimento (por omissão 1000) e, como as estatísticas recomeçam nesse instante, ficam todas a zero. O aviso sugere pôr o aquecimento a 0.

## v0.2.7 · 2026-12-21

- Tocar num bloco para o arrastar já não abre o painel de Propriedades: só abre quando se toca e larga sem arrastar. Com o dedo, pequenos tremores (até 8 pixéis) continuam a contar como toque.
- Na barra de topo, à esquerda da roda dentada das Definições, aparece "Modelo válido" a verde quando o modelo não tem erros e pode ser corrido e verificado, ou "N problemas" a vermelho com o número de erros ativos (incluindo os dos subprocessos).
- Tocar em "N problemas" abre a lista dos problemas; tocar num problema de um bloco seleciona esse bloco e abre as suas Propriedades.
- No iPhone SE, a versão deixa de aparecer na barra de topo para caber tudo.

## v0.2.6 · 2026-12-21

- Sincronizar e Juntar (modo "com o mesmo valor de um atributo"), Atributo da prioridade das filas e Registar (Desde): o campo passa a ser uma lista com todos os atributos do modelo (Figura, createTime, entityType, os declarados e os criados nos Atribuir) e, no Desde, também as variáveis globais. "Outro nome…" deixa escrever um nome novo.
- O bloco mostra na tela o atributo escolhido no Sincronizar e no Juntar.
- Com a aplicação em inglês, os blocos arrastados para o modelo ficam com nomes em inglês (Create1, Match1, Process1…), tal como os recursos, ramos, atributos, variáveis e parâmetros novos e os textos por omissão (Customer, Statistic1). Os nomes que já existem não mudam.
- Em inglês, o tipo do bloco na tela e no painel de propriedades (ex.: "Sincronizar") e os avisos de entradas e saídas por ligar passam a aparecer traduzidos.

## v0.2.5 · 2026-12-20

- Verificar fluxo: cada entidade percorre uma ligação só uma vez. Antes, a animação da saída de um bloco repetia-se à entrada no bloco seguinte, e cada entidade (por exemplo, as cópias do Separar) parecia sair duas vezes.
- Verificar fluxo: as entidades aparecem com a cor da sua Figura e mudam de cor quando um Atribuir a muda, como na 3D. O número fica escuro nas cores claras (amarelo, ciano).
- Novos testes ao Separar: Duplicar (cópias com número próprio, uma só passagem por bloco, 0 cópias, Round(Unif(150,250)), atributos e figura herdados) e Desfazer (lotes simples e lotes dentro de lotes).

## v0.2.4 · 2026-12-20

- Bloco Criar: volta a propriedade que define quantas entidades entram em cada chegada, agora com o nome **Número de entidades por chegada** (em inglês, "Number of Entities per Arrival"). Os modelos antigos mantêm o valor que tinham, e o bloco mostra-o na tela (×N) quando não é 1.

## v0.2.3 · 2026-12-20

- Modelos gravados antes da v0.2.2 com o bloco Criar voltam a abrir sem erro: a propriedade "Tamanho do lote" é retirada ao abrir o modelo (também dentro dos subprocessos), em vez de dar "o tipo Criar não tem a propriedade Lote".

## v0.2.2 · 2026-12-20

Correções nos blocos Criar e Separar.

- Bloco Criar: sai a propriedade "Tamanho do lote" (cada chegada cria uma entidade). Fica a **Primeira chegada**, o instante da primeira chegada, que o bloco passa também a mostrar na tela quando não é 0. 
- Expressões: dentro de uma função, a vírgula separa sempre os argumentos, por isso `Unif(150,250)` é um sorteio entre 150 e 250 (antes era lido como `Unif(150.250)` e dava erro). Fora das funções, `1,5` continua a ser 1.5.
- Expressões: os nomes das funções não distinguem maiúsculas de minúsculas (`Round`, `ROUND` e `round` são a mesma função). Uma função desconhecida ou com argumentos a mais ou a menos passa a ser apontada na validação, antes de correr.
- Verificar fluxo: o limite de 30 entidades conta só as chegadas; as cópias e as entidades de um lote desfeito pelo Separar já não fazem parar a verificação ao fim de 30. O limite de passos sobe de 4000 para 20000.

## v0.2.1 · 2026-12-20

Atribuir separa atributos de variáveis e o teclado deixa de esconder o campo em edição.

- Bloco Atribuir: cada atribuição começa pelo tipo, **Atributo** (característica de cada entidade) ou **Variável** (valor global do modelo). A lista de nomes mostra só os do tipo escolhido: nos atributos, a Figura (sempre) e os atributos já usados, com "Novo atributo…"; nas variáveis, as variáveis globais, com "Nova variável…", que a cria também no separador Modelo (valor inicial 0).
- Validação: uma variável usada no Atribuir tem de existir, um atributo não pode ter o nome de uma variável global e createTime e entityType não podem ser mudados. Os modelos antigos, sem tipo, continuam a funcionar como antes.
- Teclado no iPhone e iPad: o campo em edição fica sempre à vista. Com o teclado aberto, o painel de Propriedades do iPhone ao alto ocupa a área acima do teclado, as janelas encolhem para essa área e, quando aparecem ou desaparecem campos (como "Novo atributo…" ou "Expressão…"), o campo com foco volta a ser mostrado.

## v0.2.0 · 2026-12-20

Figura das entidades: cada entidade pode mudar de cor na animação.

- Todas as entidades têm o atributo **Figura** (em inglês aparece como "Figura (Picture)"). Nascem com a figura 1, a esfera laranja de sempre.
- Há 8 figuras, a mesma esfera em 8 cores, cada uma com um número interno: 1 laranja, 2 azul, 3 verde, 4 vermelho, 5 roxo, 6 amarelo, 7 ciano, 8 rosa.
- Bloco Atribuir: o alvo de cada atribuição escolhe-se numa lista com a Figura (sempre disponível), os atributos já usados ou declarados e as variáveis globais; "Novo…" cria um atributo. Com a Figura escolhida, o valor é uma lista das 8 cores (sem acrescentar figuras novas) ou "Expressão…", para a figura vir de uma variável, de um atributo ou de uma conta. Os outros atributos continuam a aceitar qualquer valor ou expressão.
- Valores da Figura fora de 1 a 8 dão a volta (9 = 1, 10 = 2, …), para um contador poder percorrer as cores.
- Vista 3D: as entidades aparecem com a cor da sua figura e mudam de cor logo que saem do Atribuir. Com um modelo glTF próprio, a cor tinge o modelo.
- O bloco Atribuir mostra o nome da cor na tela (ex.: "Figura = Azul") e a Ajuda explica o atributo.

## v0.1.9 · 2026-12-20

Sem zoom nem deslocamentos desnecessários: a app comporta-se como uma aplicação, com zoom só nos modelos.

- O zoom só existe na tela do fluxo e na vista 3D. Fora delas, a pinça do trackpad (⌘/Ctrl + roda), os gestos do iPad/iPhone e o ⌘/Ctrl + − = 0 nunca aumentam a página, nem por cima da barra de zoom ou da barra do 3D. Na tela do fluxo, ⌘/Ctrl + e ⌘/Ctrl − aproximam e afastam, e ⌘/Ctrl 0 volta aos 100%.
- A página deixou de "saltar" (efeito elástico) ao chegar ao fim de um painel no iPhone e iPad.
- Barra de cima: Novo, Abrir, Guardar, Modelos e Exemplos passaram para o menu **Ficheiro ▾**. A barra já não desliza para o lado: no computador e no iPad cabe numa linha; no iPhone usa duas linhas (o "Ajustar vista" fica no ⤢ da tela e da vista 3D, e a Ajuda passa a "?").
- Vista 3D: novo botão ⤢ para ajustar a vista ao modelo.
- Paleta de blocos mais compacta: no computador e no iPad cabe toda na coluna sem deslocar; no iPad ao alto a coluna é um pouco mais larga para os nomes não ficarem cortados.
- iPhone deitado: a paleta volta a ficar em coluna à esquerda (estava partida) e o painel do Verificar fluxo fica à direita com altura útil.
- Experiências: no iPhone os separadores ficam em duas linhas em vez de deslizarem para o lado.
- Otimização: no iPhone SE os campos já não saem da largura do ecrã.
- Continuam a deslizar só as listas cujo conteúdo é maior do que o ecrã (resultados, propriedades, ajuda, Definições) e a faixa de blocos do iPhone ao alto.

## v0.1.8 · 2026-12-19

- Em todos os campos editáveis (blocos, modelo, Definições, Experiências, Otimização, janelas e expressões), tocar para editar seleciona logo o conteúdo todo, para escrever por cima mais depressa.

## v0.1.7 · 2026-12-19

Subprocessos, Otimização em ecrã inteiro, painel Modelo e blocos com informação.

- Novo bloco **Subprocesso** (na paleta, antes do Eliminar): tem um fluxo próprio com Entrada e Saída. Abre-se com o botão ⤢ no bloco (ou "Abrir o subprocesso" nas Propriedades); no topo da tela há o caminho de volta (◂ Fluxo principal › Subprocesso). Dentro editam-se os blocos como no fluxo principal, incluindo outros subprocessos. Antes de simular, o modelo é achatado (os blocos de dentro ficam com o nome `Subprocesso_Bloco` nos resultados). Verificar fluxo mostra as entidades a passar pelo bloco Subprocesso. Avisa se a Entrada ou a Saída não estiverem ligadas.
- O botão **Cenários** passou a **Otimização** (otimização por simulação: desenho de experiências, kriging e seleção do melhor com KN/OCBA) e abre num ecrã inteiro com ✕ para fechar (Esc também fecha).
- Otimização: depois do clique em **▶ Analisar tudo**, no passo 2, tudo corre sozinho até ao resultado final (desenho, simulação, ciclo sequencial e escolha com KN). O passo a passo continua disponível em "Só gerar o desenho".
- O zoom (pinça, roda com Ctrl, gestos do Mac) só funciona nos modelos (fluxo e 3D); na página, nas janelas e nos painéis já não há zoom.
- O painel da direita só aparece quando há um bloco ou ligação selecionado; tocar numa zona vazia (2D ou 3D) fecha-o. O botão **Modelo**, ao lado de Fluxo e 3D, mostra as propriedades do modelo (já não aparecem sempre que se toca noutro bloco).
- Os blocos mostram uma indicação curta dos parâmetros principais (intervalo das chegadas, recurso e duração, percentagens do Decidir, tamanho do lote, etc.).

## v0.1.6 · 2026-12-18

Um stream de números aleatórios por fonte de aleatoriedade.

- Cada fonte de aleatoriedade tem agora, por omissão, o seu próprio stream do MRG32k3a: o tempo entre chegadas de cada Criar, o tempo de processamento de cada posto, o tamanho do lote, cada Decidir, cada escolha de saída por peso e cada Atribuir aleatório. Antes havia um stream por bloco, partilhado pelas várias fontes desse bloco.
- O número do stream vem do nome do bloco e da fonte. Não muda quando se acrescentam, apagam ou reordenam blocos, nem com a ordem dos acontecimentos. Cada réplica usa o seu substream. Os cenários (Experiências, Cenários, KN/OCBA) ficam com números aleatórios comuns bem sincronizados e a comparação é mais justa.
- Ajuda com uma secção sobre os números aleatórios.

## v0.1.5 · 2026-12-18

Experiências tradicionais, análise automática dos cenários, Verificar fluxo animado e inglês.

- Novo botão **Experiências** na barra de cima, com os sete separadores da outra app: Parâmetros (o que variar: parâmetros, capacidades dos recursos, variáveis e propriedades dos blocos), Cenários (tabela com a Base e os cenários, duplicar, subir, descer, apagar; réplicas, duração, aquecimento, semente e confiança), Resultados (média ± semiamplitude por cenário, exportação CSV), Evoluções gráficas (barras com intervalo de confiança, linha da referência, escolha dos indicadores, incluindo indicadores por expressão), Comparação (melhor cenário por indicador, empates, t emparelhado com Bonferroni, diferenças em relação a um cenário de referência), Decisão (soma ponderada com notas 0–1, pesos a somar 100%, % de 1.º lugar nas réplicas) e AHP (escala 1/5/9, razão de consistência, ranking). Todos os cenários usam as mesmas sementes. Os resultados ficam guardados no dispositivo e há aviso quando o modelo muda.
- Cenários: o botão passou para a barra de cima, ao lado de Correr e Experiências. Nova **Análise automática**: depois dos passos 1 e 2, ▶ Analisar tudo gera o desenho, simula, corre o ciclo sequencial e escolhe o melhor com KN; depois pode mudar o método no passo 5 e repetir só essa parte. Os cenários passam a ter nome (Cenário 1, 2, …) e o resultado final diz qual é o cenário escolhido.
- **Verificar fluxo** mostra a simulação na própria tela: entidades a moverem-se pelas ligações, filas e recursos ocupados em cada bloco, bloco ativo realçado, controlos para recomeçar, recuar, reproduzir e avançar, velocidade, e registo por acontecimento ou por entidade.
- Painel da direita: **Propriedades** mostra só o objeto selecionado; os dados do modelo (nome, descrição, unidade de tempo, aspeto 3D das entidades, parâmetros, recursos, variáveis e atributos) estão no separador **Modelo** (antes "Dados").
- Definições: nova opção **Idioma** (Português / English); a interface inteira passa para inglês. Ao abrir as Definições no iPad e no iPhone já não abre logo a escolha do tema. Em Sobre fica "Design and Developed by Bruno S. Gonçalves".
- Ajuda com uma secção sobre Experiências e Cenários; números formatados conforme o idioma; a barra de cima já não alarga a página no iPad.

## v0.1.4 · 2026-12-18

Zoom, realce da ligação e Definições no iPhone.

- Zoom na tela do fluxo: gesto de pinça com dois dedos (iPad/iPhone), pinça no trackpad do Mac, roda do rato e botões − / + / ⤢ no canto inferior direito, com a percentagem (tocar na percentagem volta a 100%).
- Ao arrastar um bloco (novo ou já existente) por cima de uma ligação, a ligação fica realçada a tracejado animado: se o bloco for largado ali, fica no meio dela.
- Definições refeitas para o iPhone e o iPad: o painel fica por cima de tudo, ocupa o ecrã inteiro no iPhone, respeita as margens do ecrã (notch e barra inferior), tem cabeçalho fixo com botão de fechar maior, caixas de seleção maiores com uma explicação curta, e o tema e os botões em largura total.

## v0.1.3 · 2026-12-18

Ajustes pedidos ao editor e à vista 3D.

- Ligação automática nos dois sentidos: além de ligar a entrada do bloco novo à saída livre do bloco selecionado (ou do último acrescentado), liga também a saída do bloco novo à entrada livre do bloco mais próximo (que ainda não tenha nenhuma ligação a entrar).
- Arrastar para cima de uma ligação insere o bloco no meio dela, seja um bloco novo ou um bloco já ligado. Um bloco já ligado sai do sítio onde estava e, se tinha uma entrada e uma saída, o bloco de antes e o de depois voltam a ficar ligados.
- Arrastar da paleta com o rato mais fiável (deixou de depender da captura do ponteiro).
- Vista 3D: quando há ida e volta entre dois blocos (por exemplo um retrabalho de B para A), cada sentido tem o seu caminho, lado a lado, e as entidades seguem o caminho do seu sentido.

## v0.1.2 · 2026-12-18

Funções do editor gráfico que faltavam (revisão do resumo do editor contra a app).

- Arrastar blocos da paleta para a tela também com o dedo (iPad e iPhone): arrastar para fora da paleta ou manter premido e arrastar. Com o rato continua a funcionar. Largar em cima de uma ligação insere o bloco nela.
- Duplo clique (ou duplo toque) num bloco ou numa ligação mostra um botão Apagar nesse sítio.
- Definições › Editor › **Ligação automática** (ligada por omissão): cada bloco novo liga-se à saída livre do bloco selecionado ou, se não houver, do último acrescentado. Tocar num bloco da paleta põe-no à direita do bloco de origem.
- Seleção múltipla: Shift + clique, Shift + arrastar na tela ou botão ⬚ Selecionar (para o toque), e ⌘A. Os blocos selecionados movem-se juntos e podem ser alinhados (esquerda, direita, em cima, em baixo, mesma coluna, mesma linha), distribuídos, apagados, copiados e duplicados com as ligações entre eles.
- Validação visual: os blocos com problemas ficam com contorno vermelho e um sinal "!" (com a explicação), e os problemas aparecem nas propriedades do bloco.
- Verificar fluxo: a janela fica à direita sem tapar a tela; tocar numa linha realça o bloco. Definições › Editor › **Realçar os blocos durante a verificação** (ligar/desligar).
- Construtor de expressões (ƒx) com teclas 0–9, ponto, parênteses, vírgula e apagar, sem abrir o teclado do iPad/iPhone.
- ▶ Correr abre a experiência e os resultados numa janela centrada; enquanto está aberta, o resto da app não reage.
- Modelos › iCloud: **Guardar todos no iCloud** cria o ficheiro "Research4DES - modelos.json" (no iPad/iPhone, Guardar em Ficheiros › iCloud Drive); **Abrir do iCloud** junta os modelos e fica com a versão mais recente de cada um, sem apagar nada.

## v0.1.1 · 2026-12-18

Terceira etapa da abordagem integrada: escolha do melhor cenário com garantia estatística.

- Novo passo 5 na vista Cenários, "Escolher o melhor". Os finalistas são os cenários admissíveis cujo intervalo de confiança se sobrepõe ao do melhor (até um máximo configurável).
- KN (Kim e Nelson): procedimento totalmente sequencial com zona de indiferença δ e confiança 1 − α; acrescenta réplicas uma a uma e elimina os finalistas claramente piores até sobrar um. Usa as variâncias das diferenças, por isso aproveita os números aleatórios comuns.
- OCBA (Chen et al.): reparte um orçamento fixo de réplicas pelos finalistas mais renhidos e indica a probabilidade aproximada de a escolha estar certa.
- As réplicas desta fase são novas e independentes das usadas para escolher os finalistas. Corre num Web Worker que pode ser interrompido; tabela dos finalistas (média, desvio-padrão, réplicas, réplica de eliminação) e botão para passar o cenário escolhido para os parâmetros do modelo.
- As opções da escolha ficam guardadas na definição do estudo.

## v0.1.0 · 2026-12-18

Segunda etapa da abordagem integrada: metamodelo e escolha sequencial dos cenários.

- Kriging estocástico (Ankenman, Nelson e Staum): superfície do objetivo com tendência constante, correlação gaussiana nas entradas escaladas e o ruído de cada cenário (variância da média das réplicas); β0, τ² e θ por máxima verosimilhança (Nelder–Mead com vários arranques).
- Melhoria esperada sobre o melhor cenário previsto, multiplicada pela probabilidade de cumprir cada restrição (um kriging por estatística restringida).
- Novo passo 4 na vista Cenários, "Ciclo sequencial": ajusta, escolhe o(s) cenário(s) com maior melhoria esperada (todas as combinações se os parâmetros forem inteiros e poucos, senão pontos candidatos), simula e repete, num Web Worker que pode ser interrompido. Pára quando a melhoria esperada fica abaixo da tolerância em duas iterações seguidas ou ao chegar ao máximo de cenários. O utilizador não escolhe pontos.
- Acompanhamento: tabela das iterações (maior melhoria esperada, melhor previsto, cenários novos), superfície estimada com banda de 95% e os cenários do desenho e do ciclo; os cenários do ciclo ficam marcados na tabela de resultados.

## v0.0.9 · 2026-12-18

Primeira etapa da abordagem integrada de cenários: definição do problema e desenho inicial.

- Nova vista **Cenários** (ao lado de Fluxo e 3D), em três passos.
- 1. Problema: parâmetros a variar com mínimo, máximo e inteiro; objetivo a minimizar ou maximizar como soma de termos (peso × estatística ou peso × parâmetro, por exemplo tempo na fila + 0,5 × número de operadores); restrições opcionais sobre a média de estatísticas. A definição fica guardada no modelo.
- 2. Desenho inicial em hipercubo latino: um ponto por fatia em cada eixo; entre várias arrumações escolhe a que mais espalha os pontos e menos correlaciona os parâmetros; reprodutível pela semente; cenários repetidos (parâmetros inteiros) saem só uma vez. Mostra a distância mínima, a maior correlação, o gráfico dos pontos e a lista.
- 3. Simulação dos cenários num Web Worker (pode ser interrompida), com réplicas e números aleatórios comuns; tabela ordenada pelo objetivo com intervalo de confiança e admissibilidade, gráfico do objetivo em função de um parâmetro, exportação CSV e "Usar o melhor nos parâmetros do modelo".

## v0.0.8 · 2026-12-18

Funções do editor, gráficos e ajuda.

- Gráficos ao longo do tempo (separador Gráficos dos resultados): entidades no sistema, cada fila e cada recurso; média das réplicas, cada réplica (opcional), média móvel de Welch com janela w ajustável e o fim do aquecimento marcado; cursor com valores, janela ampliada e exportação das séries em CSV. O motor recolhe as médias de cada intervalo sem mudar os resultados.
- Verificar fluxo (botão amarelo): lista os problemas do modelo (toque para ir ao bloco) ou segue as primeiras entidades, em "Tudo" ou "Por entidade" com o percurso de cada uma realçado na tela.
- Ajuda: primeiros passos, todos os blocos com as suas propriedades, todas as funções das expressões, leitura dos resultados e método de Welch.
- Modelos guardados no dispositivo (Modelos…): guardar, abrir e apagar vários modelos.
- Largar um bloco ainda sem ligações em cima de uma ligação insere-o no meio. Copiar, colar e duplicar blocos (⌘C, ⌘V, ⌘D).
- Ao entrar num campo, o valor fica todo selecionado (exceto nas expressões).
- iPad e iPhone: margens para as zonas seguras do ecrã, barra de ferramentas com deslocamento, e no iPhone ao alto a paleta passa a uma faixa no topo e o painel lateral fica em baixo.

## v0.0.7 · 2026-12-18

Blocos de espera, sinais, sincronização e lotes.

- Reter: retém as entidades na fila do bloco até a condição ser verdadeira (testada depois de cada acontecimento, com os atributos da primeira da fila), até chegar o sinal com o seu código, ou até passar o tempo máximo de espera de cada uma. Nos modos condição e tempo pode libertar várias de cada vez.
- Sinal: liberta as entidades à espera desse código nos blocos Reter e forma os lotes dos Juntar flexíveis com esse sinal. A entidade que envia o sinal segue primeiro; há um máximo opcional por bloco.
- Sincronizar: 2 a 5 entradas numeradas no bloco, filas Fila_<bloco>_1, _2…; quaisquer entidades ou com o mesmo valor de um atributo; sem grupo cada uma sai pela saída da sua entrada, com grupo saem juntas pela saída 1 (temporário ou permanente).
- Juntar: lotes por tamanho, de quaisquer entidades ou por atributo, temporários ou permanentes; flexível por condição, sinal ou tempo máximo desde a primeira entidade do lote.
- Separar: desfaz o último lote ou grupo (a entidade que o leva sai primeiro) ou duplica a entidade, com saídas Original e Cópias. Um lote temporário que chega ao Eliminar leva as suas entidades com ele.
- Editor: entradas numeradas no bloco (a ligação vai para a entrada onde se larga), saídas que mudam com as propriedades (Separar, Sincronizar), e ligações que acompanham.
- Exemplo novo: Montagem e expedição (Sincronizar, Decidir, Juntar flexível por sinal, Sinal e Separar).

## v0.0.6 · 2026-12-18

Blocos lógicos do fluxo do processo e interface alinhados com os documentos do projeto.

- Linguagem de expressões em todas as propriedades: números, parâmetros, variáveis e atributos; TNOW; aritmética, comparações, and/or/not e if(); funções matemáticas; distribuições UNIF, EXPO, NORM, TRIA, LOGN, ERLA, WEIB, GAMM; estado das filas (NEF, TMF, TXF, NMF, NXF, NTF) e dos recursos (NRO, NRL, CR, NMO, NXO, TUR).
- Construtor de expressões ƒx ao lado de cada campo, com as funções, filas, recursos e valores do modelo, e verificação enquanto se escreve.
- Recursos partilhados, variáveis globais e atributos das entidades, no novo separador Dados (com renomear, apagar e "usado em"). Renomear um objeto ou recurso atualiza as expressões que o referem.
- Filas Fila_<bloco> com disciplina FIFO, LIFO, menor valor primeiro (LVF) ou maior valor primeiro (HVF) de um atributo, e estatísticas próprias (número médio e máximo, tempo médio e máximo, entradas).
- Blocos do fluxo do processo na paleta: Criar, Processo (ocupar/esperar/libertar), Decidir (losango, por probabilidade ou condição, vários ramos e Senão), Atribuir, Ocupar recurso, Libertar recurso, Esperar, Registar (intervalo, entre passagens, contagem, expressão) e Eliminar. Os objetos Source, Server e Sink ficam no grupo "Objetos".
- Cada saída dos blocos tem uma só ligação; o Decidir tem uma saída por ramo (1.º à direita, Senão em baixo, 2.º em cima) e as ligações acompanham quando se renomeia ou apaga um ramo. Saídas por ligar aparecem destacadas e são apontadas antes de correr.
- Um Processo novo cria logo o seu recurso; Ocupar e Libertar usam o recurso existente.
- Estatísticas por tipo de entidade (Tipo_<tipo>) quando há vários tipos.
- Exemplos novos: Banco com 2 caixas (M/M/2, confere com a teoria), Oficina com urgências (fila por prioridade) e Call center com desistências (Decidir por condição sobre NEF). O Banco passa a ser o modelo inicial.
- Vista 3D com formas para os novos blocos.

## v0.0.5 · 2026-12-17

Editor de processos por bloco.

- Cada objeto pode passar a usar um tipo próprio: "Derivar" cria um tipo filho que herda tudo e continua a receber as alterações do pai; "Copiar" cria um tipo independente. Os tipos novos aparecem na paleta.
- Editor do tipo (janela própria): lista de processos com a origem de cada um (próprio, herdado ou substituído), "Substituir neste tipo" e "Voltar ao processo herdado", novos processos, renomear e apagar o tipo.
- Passos editáveis em cartões, com subir, descer e apagar, e listas aninhadas (criar, repetir, decidir "se sim / se não"). Aviso quando um passo nunca corre por vir depois de transfer ou destroy.
- Valores dos passos: número ou parâmetro, propriedade, estado do objeto, atributo da entidade, variável do sistema, distribuição, ou expressão em JSON.
- Propriedades e estados próprios do tipo, com indicação dos herdados.
- Motor: novos passos decide (por probabilidade ou condição), execute (correr outro processo do tipo) e tally (estatística própria nos resultados); atributos das entidades; variáveis do sistema (tempo atual, idade da entidade, fila, capacidade ocupada e total).
- Validação dos processos: propriedades, estados, processos e passos desconhecidos são apontados antes de correr.

## v0.0.4 · 2026-12-17

Vista 3D.

- Separador Fluxo / 3D na tela: o mesmo modelo nas duas vistas.
- Cena 3D em Three.js com chão, grelha, sombras e câmara orbital (rodar, aproximar, deslocar). "Ajustar vista" enquadra o modelo.
- Formas de base para Source, Server e Sink; ligações desenhadas no chão com o sentido do fluxo.
- Animação ao vivo: o motor corre aos poucos e as entidades aparecem em fila, em serviço (uma por unidade de capacidade) e em deslocação nas ligações. Reproduzir, pausa (espaço), recomeçar, velocidade de 0,5× a 100×, relógio e estado de cada posto.
- Ligações com tempo de deslocação (valor fixo, distribuição ou parâmetro); conta no tempo em sistema.
- Modelos glTF/GLB por objeto e para as entidades (por endereço), com tamanho normalizado e animações próprias do modelo a tocar.
- Pegas para mover, rodar e escalar cada objeto na vista 3D (W, E, R), com escala proporcional e encaixe na grelha; as alterações ficam no modelo e podem ser desfeitas.
- Motor: avanço por etapas (start, advanceTo, results) para a animação, com os mesmos resultados de uma corrida completa.
- Exemplo "Linha com dois postos" passa a ter tempos de deslocação.

## v0.0.3 · 2026-12-17

Modelação em fluxo de processo.

- Editor visual: paleta de objetos (Source, Server, Sink e tipos do modelo), tela com blocos arrastáveis e grelha, ligações puxadas do círculo de saída de um bloco para outro, zoom com a roda do rato e deslocamento arrastando o fundo.
- Painel de propriedades: nome do objeto, tipo e herança, propriedades com valor fixo ou distribuição (9 distribuições), e qualquer valor pode ser ligado a um parâmetro escrevendo o seu nome. Botão "repor" volta ao valor por omissão do tipo.
- Ligações com pesos (percentagem mostrada na tela quando há várias saídas).
- Separador Parâmetros: criar, renomear (atualiza as referências), apagar, valor, mínimo, máximo, só inteiros, e onde cada parâmetro é usado.
- Separador Correr: duração, aquecimento, réplicas, semente e nível de confiança; resultados por objeto com intervalos de confiança; exportação das réplicas em CSV.
- Novo, Abrir e Guardar modelos em JSON (.r4des.json); exemplos "Fila M/M/c" e "Linha com dois postos" (com retrabalho).
- Desfazer e refazer (⌘Z, ⇧⌘Z), apagar com Delete, e gravação automática do modelo no browser.

## v0.0.2 · 2026-12-17

Motor de simulação, separado da interface.

- Gerador de números aleatórios MRG32k3a (L'Ecuyer) com streams e substreams: um stream por objeto e um substream por réplica, o que dá números aleatórios comuns entre cenários. Validado contra os valores de referência do RngStreams.
- Distribuições: constante, uniforme, exponencial, triangular, normal, lognormal, Erlang, gama, Weibull e discreta.
- Lista de eventos (heap), entidades e uma pequena linguagem de processos: delay, seize, release, transfer, create, repeat, assign, destroy.
- Formato de modelo em JSON aberto: parâmetros externos (com limites, para a geração de cenários), tipos de objeto, instâncias e ligações com pesos.
- Objetos de base Source, Server e Sink escritos como dados, no mesmo formato dos objetos do utilizador. Herança (derivar, com substituição de processos) e cópia independente.
- Réplicas, período de aquecimento e estatísticas por observação e ponderadas no tempo, com intervalos de confiança t de Student.
- Validação: os intervalos de 95% cobrem os valores teóricos das filas M/M/1, M/M/2 e M/M/3 (utilização, espera, fila, tempo em sistema).
- O motor compila sem acesso ao browser (verificação própria no build) e corre num Web Worker na app.
- Demonstração na página inicial: fila M/M/c com parâmetros editáveis e comparação com a teoria.

## v0.0.1 · 2026-12-17

Base da aplicação web.

- Projeto em TypeScript com Vite, publicado automaticamente no GitHub Pages a cada envio para `main`.
- Estrutura com o motor (`src/engine`) separado da interface (`src/ui`) e dos serviços da app (`src/app`).
- Painel de definições: tema (sistema, claro, escuro), versão instalada e data de compilação.
- Verificação de atualizações: compara a versão aberta com o `version.json` publicado, mostra aviso e atualiza com um clique. Opção para verificar automaticamente ao abrir.
- Testes automáticos (Vitest) para a comparação de versões e a verificação de atualizações.

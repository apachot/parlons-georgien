let question = null;
let answered = false;
let quizBusy = false;
let attempts = 0;
const seen = new Set();
let orderSelection = [];
let orderTiles = [];
const quizBox = document.querySelector('#quiz');
const mode = quizBox?.dataset.mode || 'mixed';
const exerciseMode = quizBox?.dataset.exercise === 'mixed' ? '' : (quizBox?.dataset.exercise || '');

function renderOrderSelection() {
  const assembled = document.querySelector('#assembled-answer');
  const reset = document.querySelector('#reset-order');
  if (!assembled) return;
  assembled.replaceChildren();
  if (reset) reset.disabled = orderSelection.length === 0;
  if (!orderSelection.length) {
    assembled.textContent = 'Touchez les mots dans le bon ordre…';
    return;
  }
  orderSelection.forEach((selection, position) => {
    if (position) assembled.append(document.createTextNode(' '));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'word-tile assembled-word ka';
    remove.textContent = selection.word;
    remove.setAttribute('aria-label', `Retirer « ${selection.word} » de la phrase`);
    remove.title = 'Cliquer pour retirer ce mot';
    remove.addEventListener('click', () => {
      orderSelection.splice(position, 1);
      if (orderTiles[selection.index]) orderTiles[selection.index].disabled = false;
      renderOrderSelection();
    });
    assembled.append(remove);
  });
}

function resetOrderSelection() {
  orderSelection = [];
  orderTiles.forEach(tile => { tile.disabled = false; });
  renderOrderSelection();
}

async function loadQuestion() {
  clearAutoAdvance();
  answered = false;
  document.querySelector('#quiz-feedback').textContent = '';
  document.querySelector('#quiz-feedback').className = 'feedback';
  document.querySelector('#quiz-next').classList.add('hidden');
  document.querySelector('#difficulty').classList.add('hidden');
  document.querySelector('#georgian-input').disabled = false;
  document.querySelector('#submit-typed').disabled = false;
  document.querySelector('#submit-order').disabled = false;
  document.querySelector('#quiz-choices').innerHTML = '<span class="muted">Préparation de la question…</span>';
  const exclude = [...seen].join(',');
  const exercise = mode === 'review' ? 'mcq' : exerciseMode || ['mcq','type','match','order'][(attempts) % 4];
  const response = await fetch(appPath(`/api/quiz?mode=${encodeURIComponent(mode)}&exercise=${exercise}&exclude=${encodeURIComponent(exclude)}`));
  question = await response.json();
  if (question.empty) {
    document.querySelector('#quiz-word').textContent = 'Révisions terminées ✨';
    document.querySelector('#quiz-choices').innerHTML = `<p>${question.message}</p><a class="button primary" href="${appPath('/')}">Retour à l’accueil →</a>`;
    document.querySelector('#quiz-translit').textContent = '';
    document.querySelector('#quiz-pron').textContent = '';
    document.querySelector('#quiz-audio').disabled = true;
    return;
  }
  document.querySelector('#quiz-instruction').textContent = ({mcq:'Traduisez en français',type:'Écrivez en géorgien',match:'Associez le français et le géorgien',order:'Remettez la phrase dans l’ordre'})[exercise];
  document.querySelector('#quiz-word').textContent = question.question;
  document.querySelector('#quiz-word').classList.toggle('ka', exercise === 'mcq');
  document.querySelector('#quiz-translit').textContent = exercise === 'mcq' ? question.translit || '' : '';
  document.querySelector('#quiz-pron').textContent = '≈ ' + (question.pron || '');
  document.querySelector('#quiz-pron').classList.add('hidden');
  document.querySelector('#quiz-pron-toggle').textContent = 'Afficher la prononciation';
  const audio = document.querySelector('#quiz-audio');
  audio.classList.toggle('hidden', exercise !== 'mcq');
  document.querySelector('#quiz-pron-toggle').classList.toggle('hidden', exercise !== 'mcq');
  audio.disabled = false; audio.dataset.speak = question.prompt; audio.dataset.original = '▶ Écouter'; audio.textContent = '▶ Écouter';
  audio.onclick = () => playSpeech(question.prompt, 'ka', audio);
  const holder = document.querySelector('#quiz-choices'); holder.innerHTML = '';
  document.querySelector('#typed-answer').classList.toggle('hidden', exercise !== 'type');
  document.querySelector('#order-answer').classList.toggle('hidden', exercise !== 'order');
  if (exercise === 'type') {
    const input = document.querySelector('#georgian-input'); input.value = ''; input.focus();
    renderKeyboard();
    document.querySelector('#submit-typed').onclick = () => submitAnswer(input.value, document.querySelector('#submit-typed'));
  } else if (exercise === 'order') {
    const bank = document.querySelector('#word-bank'), assembled = document.querySelector('#assembled-answer');
    bank.innerHTML = ''; orderSelection = []; orderTiles = [];
    const submitOrder = document.querySelector('#submit-order');
    let controls = document.querySelector('#order-controls');
    if (!controls) {
      controls = document.createElement('div'); controls.className = 'order-controls'; controls.id = 'order-controls';
      submitOrder.before(controls); controls.append(submitOrder);
    }
    let resetOrder = document.querySelector('#reset-order');
    if (!resetOrder) {
      resetOrder = document.createElement('button'); resetOrder.type = 'button'; resetOrder.id = 'reset-order';
      resetOrder.className = 'button secondary'; resetOrder.textContent = 'Tout effacer';
      controls.prepend(resetOrder);
    }
    resetOrder.onclick = resetOrderSelection;
    const words = [...question.order_words].sort(() => Math.random() - .5);
    words.forEach((word, index) => {
      const button = document.createElement('button'); button.className = 'word-tile ka'; button.textContent = word;
      button.onclick = () => {
        if (button.disabled) return;
        button.disabled = true;
        orderSelection.push({word, index});
        renderOrderSelection();
      };
      orderTiles[index] = button;
      bank.append(button);
    });
    renderOrderSelection();
    submitOrder.onclick = e => submitAnswer(orderSelection.map(item => item.word).join(' '), e.currentTarget);
  } else {
    const choices = [...question.choices].sort(() => Math.random() - .5);
    choices.forEach(label => {
      const button = document.createElement('button'); button.className = 'choice';
      if (exercise === 'match') button.classList.add('ka');
      button.textContent = label;
      button.addEventListener('click', () => submitAnswer(label, button)); holder.append(button);
    });
  }
  offerDontKnowButton(holder, async button => {
    if (!question || quizBusy) return;
    quizBusy = true; button.disabled = true;
    try {
      const response = await fetch(appPath('/api/answer'), {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({id:question.id, kind:question.kind, answer:''})});
      if (!response.ok) throw new Error('Réponse non enregistrée');
      seen.add(question.id);
      advanceQuiz();
    } catch (_) {
      button.disabled = false;
      const feedback = document.querySelector('#quiz-feedback');
      feedback.textContent = 'Le passage n’a pas pu être enregistré. Réessayez.';
      feedback.className = 'feedback try-again';
    } finally { quizBusy = false; }
  });
  attempts++;
  const sessionCount = document.querySelector('#session-count');
  if (sessionCount) sessionCount.textContent = `Question ${attempts} · vocabulaire et révision`;
  document.querySelector('.quiz-progress i').style.width = `${Math.min(100, attempts * 10)}%`;
}

async function submitAnswer(value, button) {
  if (answered || quizBusy) return;
  quizBusy = true;
  button.disabled = true;
  let result;
  try {
    const response = await fetch(appPath('/api/answer'), {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({id:question.id, kind:question.kind, answer:value})});
    result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Correction impossible');
  } catch (_) {
    button.disabled = false;
    document.querySelector('#quiz-feedback').textContent = 'La réponse n’a pas pu être vérifiée. Réessayez.';
    document.querySelector('#quiz-feedback').className = 'feedback try-again';
    quizBusy = false;
    return;
  }
  const answerCorrect = result.correct;
  const feedback = document.querySelector('#quiz-feedback');
  if (!result.correct) {
    if (!['type', 'order'].includes(question.exercise)) button.classList.add('choice-wrong');
    if (question.exercise === 'order') {
      resetOrderSelection();
    } else if (question.exercise !== 'type') {
      button.disabled = true;
    }
    document.querySelector('#submit-typed').disabled = false;
    document.querySelector('#submit-order').disabled = false;
    document.querySelector('#georgian-input').disabled = false;
    document.querySelectorAll('#georgian-keyboard .key').forEach(key => { key.disabled = false; });
    document.querySelector('#difficulty').classList.add('hidden');
    document.querySelector('#quiz-next').classList.add('hidden');
    feedback.textContent = 'Pas tout à fait. Gardez cette question et réessayez.';
    feedback.className = 'feedback try-again';
    offerSkipButton(feedback, () => {
      seen.add(question.id);
      advanceQuiz();
    });
    quizBusy = false;
    return;
  }

  answered = true;
  seen.add(question.id);
  playSuccessSound();
  document.querySelectorAll('#quiz-choices .choice').forEach(c => c.disabled = true);
  button.classList.add('choice-correct');
  document.querySelectorAll('.word-tile').forEach(c => c.disabled = true);
  document.querySelectorAll('#assembled-answer .assembled-word').forEach(c => c.disabled = true);
  const resetOrderButton = document.querySelector('#reset-order');
  if (resetOrderButton) resetOrderButton.disabled = true;
  document.querySelector('#submit-typed').disabled = true;
  document.querySelector('#submit-order').disabled = true;
  document.querySelector('#georgian-input').disabled = true;
  document.querySelectorAll('#georgian-keyboard .key').forEach(key => { key.disabled = true; });
  feedback.textContent = `Bien joué ! ${result.explanation}`;
  feedback.className = 'feedback success';
  const difficulty = document.querySelector('#difficulty'); difficulty.classList.remove('hidden');
  difficulty.querySelectorAll('button').forEach(b => b.disabled = false);
  difficulty.querySelectorAll('button').forEach(button => button.onclick = async () => {
    clearAutoAdvance();
    const saved = await fetch(appPath(`/api/difficulty/${question.id}`), {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({quality:Number(button.dataset.quality)})}).then(r=>r.json());
    difficulty.querySelectorAll('button').forEach(b => b.disabled = true);
    difficulty.querySelector('span').textContent = saved.due_in_days === 0 ? 'Noté : retour dans environ 10 minutes.' : `Noté : prochaine révision dans ${saved.due_in_days} jour(s).`;
    if (answerCorrect) scheduleAutoAdvance(advanceQuiz, 1200);
  });
  document.querySelector('#quiz-next').classList.remove('hidden');
  scheduleAutoAdvance(advanceQuiz, 2600);
  quizBusy = false;
}

function advanceQuiz() {
  clearAutoAdvance();
  if (attempts >= 10) finishSession();
  else loadQuestion();
}

async function renderKeyboard() {
  const letters = await fetch(appPath('/api/alphabet/keys')).then(r => r.json());
  const keyboard = document.querySelector('#georgian-keyboard'); keyboard.innerHTML = '';
  for (let i = 0; i < letters.length; i += 11) {
    const line = document.createElement('div'); line.className = 'keyboard-row';
    letters.slice(i, i + 11).forEach(letter => {
      const key = document.createElement('button'); key.type = 'button'; key.className = 'key ka'; key.textContent = letter;
      key.onclick = () => { const input = document.querySelector('#georgian-input'); input.value += letter; input.focus(); };
      line.append(key);
    }); keyboard.append(line);
  }
  const controls = document.createElement('div'); controls.className = 'keyboard-row';
  [['␣','space'],['⌫','delete']].forEach(([label,action]) => {
    const key = document.createElement('button'); key.type='button'; key.className='key key-wide'; key.textContent=label;
    key.onclick=()=>{const input=document.querySelector('#georgian-input');input.value=action==='space'?input.value+' ':input.value.slice(0,-1);input.focus();};controls.append(key);
  }); keyboard.append(controls);
}
document.querySelector('#quiz-next')?.addEventListener('click', advanceQuiz);
document.querySelector('#quiz-start')?.addEventListener('click', event => {
  event.currentTarget.classList.add('hidden');
  loadQuestion();
});
function finishSession() {
  document.querySelector('#quiz-instruction').textContent = 'Séance terminée';
  document.querySelector('#quiz-word').textContent = 'Belle régularité !';
  document.querySelector('#quiz-word').classList.remove('ka');
  document.querySelector('#quiz-translit').textContent = '';
  document.querySelector('#quiz-pron').textContent = '';
  document.querySelector('#quiz-pron-toggle').classList.add('hidden');
  document.querySelector('#quiz-audio').classList.add('hidden');
  document.querySelector('#quiz-choices').innerHTML = `<p>Vous avez travaillé plusieurs mots et tournures. Revenez demain pour les prochaines révisions.</p><a class="button primary" href="${appPath('/')}">Retour au tableau de bord →</a>`;
  document.querySelector('#typed-answer').classList.add('hidden');
  document.querySelector('#order-answer').classList.add('hidden');
  document.querySelector('#difficulty').classList.add('hidden');
  document.querySelector('#quiz-next').classList.add('hidden');
}
document.querySelector('#quiz-pron-toggle')?.addEventListener('click', () => {
  const pron = document.querySelector('#quiz-pron'); pron.classList.toggle('hidden');
  document.querySelector('#quiz-pron-toggle').textContent = pron.classList.contains('hidden') ? 'Afficher la prononciation' : 'Masquer la prononciation';
});
if (quizBox && !quizBox.classList.contains('hidden') && !quizBox.dataset.exercise) loadQuestion();

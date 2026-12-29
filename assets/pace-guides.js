/* Progressive enhancement of delivered pace charts and the final-week worksheet. */
(() => {
  'use strict';
  const math = window.MPKMPaceMath;
  if (!math) return;
  const $ = id => document.getElementById(id);
  const action = name => document.dispatchEvent(new CustomEvent('mpk:action', {detail:{action:name}}));
  function rows(target, values) {
    target.replaceChildren(...values.map(([label, value]) => {
      const tr = document.createElement('tr'), th = document.createElement('th'), td = document.createElement('td');
      th.scope = 'row'; th.textContent = label; td.textContent = value;
      tr.append(th, td); return tr;
    }));
  }
  function state(prefix, message) {
    $(prefix + '-error').textContent = message || '';
    $(prefix + '-error').hidden = !message;
    $(prefix + '-result').hidden = Boolean(message);
  }
  function enhance(id, update) {
    const form = $(id);
    if (!form) return;
    const run = () => {
      form.querySelectorAll('[aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));
      return update(form);
    };
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (run()) action('calculate');
      else {
        const bad = Array.from(form.querySelectorAll('input,select')).find(el => !el.validity.valid || !el.value.trim()) || form.querySelector('input');
        bad?.setAttribute('aria-invalid','true'); bad?.focus();
      }
    });
    form.addEventListener('input', run);
    form.addEventListener('change', run);
    form.hidden = false;
    run();
  }
  let halfTotal = 7200;
  if ($('half-chart-form')) {
    const query = new URLSearchParams(location.search);
    if (math.parseFinish(query.get('time')) != null) $('hc-value').value = query.get('time');
    const band = $('hc-band');
    $('hc-mode').addEventListener('input', () => {
      const finish = $('hc-mode').value === 'finish';
      $('hc-value-label').textContent = finish ? 'Finish time (h:mm:ss)' : 'Pace (m:ss)';
      $('hc-value').value = finish ? math.clock(halfTotal) : math.pace(halfTotal / math.HALF * ($('hc-unit').value === 'mile' ? math.MILE : 1), 1);
    });
    enhance('half-chart-form', () => {
      const isFinish = $('hc-mode').value === 'finish';
      const raw = isFinish ? math.parseFinish($('hc-value').value) : math.parsePace($('hc-value').value);
      const total = raw == null ? null : isFinish ? raw : raw * math.HALF / ($('hc-unit').value === 'mile' ? math.MILE : 1);
      if (!(total > 0 && Math.round(total) > 0 && Math.round(total) < 86400)) {
        state('hc', 'Enter h:mm:ss for a positive finish under 24 hours, or a positive m:ss pace with seconds below 60.');
        band.removeAttribute('href'); band.setAttribute('aria-disabled','true'); return false;
      }
      state('hc'); halfTotal = total;
      $('hc-summary').textContent = `${math.clock(total)} finish · ${math.pace(total / math.HALF,1)}/km · ${math.pace(total / math.HALF * math.MILE,1)}/mile`;
      rows($('hc-splits'), math.halfSplits(total).map(({km,seconds}) => [km === math.HALF ? 'Finish · 21.0975 km' : km + ' km', math.clock(seconds)]));
      const t = Math.round(total), unit = $('hc-unit').value === 'mile' ? 'mi' : 'km';
      band.href = '/printable-pace-band/?' + new URLSearchParams({distance:'half', h:String(Math.floor(t / 3600)), m:String(Math.floor(t / 60) % 60), s:String(t % 60), unit, strategy:'even'}) + '#generator';
      band.removeAttribute('aria-disabled'); return true;
    });
    band.addEventListener('click', event => {
      if (!band.hasAttribute('href')) { event.preventDefault(); return; }
      action('open_pace_band');
    });
  }
  const time = seconds => seconds >= 3600 ? math.clock(seconds) : math.pace(seconds, 1).replace(/\.0$/, '');
  function showSession(pace, metres, count, recovery) {
    const plan = math.trackSession(pace, metres, count, recovery);
    const parts = [];
    if (plan.laps) parts.push(plan.laps === 1 ? `400 m in ${time(plan.lapSeconds)}` :
      `${plan.laps} × 400 m in ${time(plan.lapSeconds)} each`);
    if (plan.remainder) parts.push(`${plan.remainder} m in ${time(plan.partialSeconds)}`);
    $('track-set').textContent = `${count} × ${metres.toLocaleString('en-AU')} m`;
    $('track-laps').textContent = parts.join(', then ');
    $('track-rep-time').textContent = time(plan.repSeconds);
    const km = plan.fastMetres / 1000;
    $('track-fast-distance').textContent = km + ' km';
    $('track-fast-miles').textContent = $('track-mode').value === 'mile' ? (km / math.MILE).toFixed(3) + ' mi' : '';
    $('track-fast-time').textContent = time(plan.fastSeconds);
    $('track-total').textContent = time(plan.totalSeconds);
    $('track-rest').textContent = plan.recoverySeconds
      ? `Recovery · ${plan.breaks} × ${time(recovery)} = ${time(plan.recoverySeconds)} between reps.`
      : 'No recovery time between reps.';
  }
  if ($('track-pace-form')) {
    const value = $('track-value'), print = document.querySelector('[data-pace-print="#calculator"]');
    const fields = [$('track-distance'), $('track-count'), $('track-recovery')].filter(Boolean);
    const factor = () => ({lap: 0.4, mile: math.MILE, km: 1})[$('track-mode').value];
    let trackPace = 300, converted = null;
    $('track-mode').addEventListener('input', () => {
      $('track-value-label').textContent = $('track-mode').value === 'lap' ? '400 m time (m:ss)' : 'Pace (m:ss)';
      // Preserve the underlying speed when switching units despite the rounded display.
      if (math.parsePace(value.value) != null) value.value = converted = math.pace(trackPace * factor(), 1);
    });
    value.addEventListener('input', () => { converted = null; });
    enhance('track-pace-form', () => {
      const repeats = $('track-plan')?.value === 'repeats';
      for (const field of fields) {
        field.disabled = !repeats;
        field.closest('label').hidden = !repeats;
      }
      if ($('track-submit')) $('track-submit').textContent = repeats ? 'Calculate session' : 'Calculate track splits';
      print.textContent = repeats ? 'Print my repeat session / save PDF' : 'Print my calculated track splits';
      const input = math.parsePace(value.value);
      let error;
      value.setCustomValidity(input == null ? 'Enter a positive minutes:seconds value, with seconds below 60.' : '');
      if (input == null) error = value.validationMessage;
      else {
        if (value.value !== converted) trackPace = input / factor();
        const invalid = repeats && fields.find(field => !field.validity.valid);
        if (invalid) error = `Enter ${invalid.labels[0].textContent.trim().toLowerCase()} as a whole number from ${invalid.min} to ${invalid.max}.`;
      }
      state('track', error);
      print.disabled = Boolean(error);
      if (error) return false;
      $('track-summary').textContent = `${math.pace(trackPace,1)}/km · ${math.pace(trackPace * math.MILE,1)}/mile · ${math.pace(trackPace * .4,1)} per 400 m`;
      if ($('track-session')) {
        $('track-session').hidden = !repeats;
        $('track-splits').hidden = repeats;
      }
      if (repeats) showSession(trackPace, ...fields.map(field => field.valueAsNumber));
      else rows($('track-times'), math.trackTimes(trackPace).map(({metres,seconds}) => [metres.toLocaleString('en-AU') + ' m', math.pace(seconds,1)]));
      return true;
    });
  }
  if ($('singles-form')) {
    const form = $('singles-form'), pace = $('singles-pace'), count = $('singles-count');
    const duration = $('singles-duration'), rest = $('singles-rest');
    const print = document.querySelector('[data-pace-print="#workout-builder"]');
    const targets = new Map([['conservative','Conservative'], ['moderate','Moderate'], ['advanced','Upper-end cap']]);
    let source = 'Example pace · Choose your own before training.';
    pace.addEventListener('input', () => { source = 'Pace entered by you'; });
    function update() {
      const speed = math.parsePace(pace.value);
      pace.setCustomValidity(speed == null ? 'Enter a positive pace per km in m:ss, such as 5:00.' : '');
      let error = pace.validationMessage;
      if (!error && !count.validity.valid) error = 'Enter 1 to 99 whole repetitions.';
      if (!error && !duration.validity.valid) error = 'Use 0.5 to 60 minutes per rep in half-minute steps.';
      if (!error && !rest.validity.valid) error = 'Enter 0 to 3,600 whole seconds between reps.';
      state('singles', error);
      print.disabled = Boolean(error);
      if (error) return false;

      const reps = count.valueAsNumber, minutes = duration.valueAsNumber, recovery = rest.valueAsNumber;
      const plan = math.timedSession(speed, reps, minutes, recovery);
      const parts = [];
      if (plan.laps) parts.push(plan.laps + (plan.laps === 1 ? ' lap' : ' laps'));
      if (plan.remainder) parts.push(plan.remainder + ' m');
      $('singles-set').textContent = reps + ' × ' + minutes + ' min at ' + math.pace(speed, 1).replace(/\.0$/, '') + '/km';
      $('singles-source').textContent = source;
      $('singles-work').textContent = time(plan.fastSeconds);
      $('singles-total').textContent = time(plan.totalSeconds);
      $('singles-breaks').textContent = plan.recoverySeconds ? plan.breaks + ' × ' + time(recovery) : 'None';
      $('singles-lap').textContent = time(plan.lapSeconds);
      $('singles-distance').textContent = 'About ' + plan.metres.toLocaleString('en-AU') + ' m' +
        (plan.laps ? ', or ' + parts.join(' + ') : '') + '.';
      return true;
    }
    enhance('singles-form', update);
    form.querySelectorAll('[data-minutes]').forEach(button => button.addEventListener('click', () => {
      count.value = '3';
      duration.value = button.dataset.minutes;
      form.dispatchEvent(new Event('input'));
    }));
    function loadTarget() {
      const prefix = '#workout-builder?';
      if (!location.hash.startsWith(prefix)) return;
      const params = new URLSearchParams(location.hash.slice(prefix.length));
      const target = targets.get(params.get('target'));
      pace.value = target && math.parsePace(params.get('pace')) != null ? params.get('pace') : '';
      source = target + ' · Sub-threshold calculator estimate';
      form.dispatchEvent(new Event('input'));
      $('workout-heading').focus({preventScroll:true});
      $('workout-builder').scrollIntoView();
    }
    loadTarget();
    window.addEventListener('hashchange', loadTarget);
  }
  enhance('half-taper-form', form => {
    const invalid = Array.from(form.querySelectorAll('input')).some(el => !el.value.trim() || !el.validity.valid);
    if (invalid) { state('ht','Complete the baseline, percentage, warm-up and day shares within their displayed ranges.'); return false; }
    const baseline = Number($('ht-baseline').value), pct = Number($('ht-percentage').value);
    const weights = [6,5,4,3,2,1].map(n => Number($('ht-day-' + n).value));
    let plan;
    try { plan = math.taperSchedule(baseline, pct, weights); }
    catch (_) { state('ht','Give at least one training day a positive share. Zero leaves a day unallocated.'); return false; }
    const unit = $('ht-unit').value, race = math.HALF / (unit === 'miles' ? math.MILE : 1), warmup = Number($('ht-warmup').value);
    state('ht');
    $('ht-summary').textContent = `${plan.total.toFixed(1)} ${unit} training before the race, from a ${baseline.toFixed(1)} ${unit} baseline at ${pct}%.`;
    rows($('ht-days'), plan.days.map((value, i) => ['Day −' + (6-i), value.toFixed(1) + ' ' + unit]));
    $('ht-total').textContent = `Race-window total: ${plan.total.toFixed(1)} ${unit} training + ${warmup.toFixed(1)} ${unit} race-day warm-up/cool-down + ${race.toFixed(4)} ${unit} race = ${(plan.total + warmup + race).toFixed(1)} ${unit}.`;
    return true;
  });
  enhance('pace-conversion-form', () => {
    const value = math.parsePace($('pc-value').value), from = $('pc-unit').value;
    if (value == null) { state('pc','Enter a positive minutes:seconds pace, with seconds below 60.'); return false; }
    state('pc');
    const km = value / (from === 'mile' ? math.MILE : 1);
    $('pc-summary').textContent = `${math.pace(km,1)} /km = ${math.pace(km * math.MILE,1)} /mile`;
    return true;
  });
  document.querySelectorAll('[data-pace-print]').forEach(button => {
    button.hidden = false;
    button.addEventListener('click', () => {
      const target = document.querySelector(button.dataset.pacePrint);
      if (!target || target.querySelector('[role="alert"]:not([hidden])')) return;
      document.querySelectorAll('.print-target').forEach(el => el.classList.remove('print-target'));
      target.classList.add('print-target'); document.body.classList.add('print-reference');
      action('print_reference'); window.print();
    });
  });
  window.addEventListener('afterprint', () => document.body.classList.remove('print-reference'));
})();

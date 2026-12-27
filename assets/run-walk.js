/* Time-based run/walk intervals, including a partial final interval and stops. */
(() => {
  'use strict';
  const marathon = 42.195;
  const positive = value => Number.isFinite(value) && value > 0;

  function solveIntervals(moving, run, walk, walkingPace) {
    if (![moving, run, walk, walkingPace].every(positive)) return null;
    const cycles = Math.floor(moving / (run + walk));
    const partial = moving - cycles * (run + walk);
    const walkingTime = cycles * walk + Math.max(0, partial - run);
    const runningTime = moving - walkingTime;
    const walkingDistance = walkingTime / walkingPace;
    const runningDistance = marathon - walkingDistance;
    const runningPace = runningTime / runningDistance;
    if (!positive(runningPace)) return null;
    return {cycles, partial, walkingTime, runningTime, walkingDistance, runningDistance, runningPace};
  }

  // Seconds, km and seconds/km. Invalid or impossible plans return null.
  // Include stop locations and finish once. Arrival excludes stops at that km,
  // departure includes them. Retain full precision until display.
  const defaultCheckpoints = [
    ...Array.from({length: 42}, (_, i) => i + 1), marathon / 2
  ];
  function schedule(options) {
    if (!options) return null;
    const {target, run, walk, walkingPace, stops = [], checkpoints = defaultCheckpoints} = options;
    if (!positive(target) || !Array.isArray(stops) || !Array.isArray(checkpoints)) return null;
    const distances = new Set(checkpoints);
    for (const km of distances) {
      if (!Number.isFinite(km) || km < 0 || km > marathon) return null;
    }
    distances.add(marathon);
    const pauses = new Map();
    for (const stop of stops) {
      if (!positive(stop?.km) || stop.km >= marathon || !positive(stop.seconds)) return null;
      pauses.set(stop.km, (pauses.get(stop.km) || 0) + stop.seconds);
      distances.add(stop.km);
    }
    const stopped = [...pauses.values()].reduce((sum, seconds) => sum + seconds, 0);
    const plan = solveIntervals(target - stopped, run, walk, walkingPace);
    if (!plan) return null;

    // Invert distance on the moving clock, then add pauses on the race clock.
    const runKm = run / plan.runningPace;
    const cycleKm = runKm + walk / walkingPace;
    let paused = 0;
    const rows = [...distances].sort((a, b) => a - b).map(km => {
      const cycles = Math.floor(km / cycleKm);
      const remainder = km - cycles * cycleKm;
      const moving = cycles * (run + walk) + Math.min(remainder, runKm) * plan.runningPace
        + Math.max(0, remainder - runKm) * walkingPace;
      const arrival = km === marathon ? target : moving + paused;
      const duration = pauses.get(km) || 0;
      paused += duration;
      return {km, arrival, departure: arrival + duration};
    });
    return {...plan, stopped, rows};
  }

  // Transport whole seconds and distances in km regardless of display units.
  function writePlan(params, plan) {
    params.set('strategy', 'runwalk');
    for (const key of ['run', 'walk', 'walkingPace', 'stopped']) params.set(key, plan[key]);
    for (const {km, seconds} of plan.stops) params.append('stop', km + ':' + seconds);
  }

  function readPlan(params) {
    const run = Number(params.get('run'));
    const walk = Number(params.get('walk'));
    const walkingPace = Number(params.get('walkingPace'));
    const stopped = Number(params.get('stopped'));
    const stops = params.getAll('stop').map(value => {
      const [km, seconds, ...extra] = value.split(':');
      return {km: Number(km), seconds: extra.length ? NaN : Number(seconds)};
    });
    if (!params.has('stopped') || ![run, walk, walkingPace, stopped].every(Number.isInteger) ||
        run < 30 || run > 7200 || run % 30 || walk < 30 || walk > 3600 || walk % 30 ||
        walkingPace < 1 || walkingPace > 3599 || stopped < 0 || stopped > 7200 || stopped % 30 ||
        stops.some(s => !(s.km > 0 && s.km < marathon && Number.isInteger(s.seconds) && s.seconds > 0)) ||
        stops.reduce((sum, s) => sum + s.seconds, 0) !== stopped) return null;
    return {run, walk, walkingPace, stopped, stops};
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = {schedule};
    return;
  }
  window.MPKMRunWalk = {schedule, readPlan, writePlan};

  const form = document.getElementById('run-walk-form');
  if (!form) return;
  const $ = id => document.getElementById(id);
  const goalFields = ['h', 'm', 's'].map($);
  const fields = ['rw-run', 'rw-walk', 'rw-walk-min', 'rw-walk-sec', 'rw-stops'].map($);
  const clock = seconds => {
    const value = Math.round(seconds);
    return `${Math.floor(value / 3600)}:${String(Math.floor(value / 60) % 60).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
  };
  const pace = seconds => {
    const tenths = Math.round(seconds * 10);
    return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, '0')}.${tenths % 10}`;
  };
  const band = $('rw-band');
  const list = $('rw-list');
  function labelStops() {
    Array.from(list.children).forEach((row, i) => {
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', 'Stop ' + (i + 1));
      row.querySelector('button').setAttribute('aria-label', 'Remove stop ' + (i + 1));
    });
  }
  function addStop(km, seconds) {
    const row = $('rw-stop-template').content.firstElementChild.cloneNode(true);
    const [distance, duration] = row.querySelectorAll('input');
    distance.value = km;
    duration.value = seconds;
    row.querySelector('button').addEventListener('click', () => {
      row.remove();
      labelStops();
      $('rw-add').focus();
      update();
    });
    list.append(row);
    return distance;
  }

  if (band) {
    const query = new URLSearchParams(location.search);
    const plan = readPlan(query);
    if (plan && query.get('strategy') === 'runwalk') {
      for (const key of ['h', 'm', 's']) $(key).value = query.get(key);
      $('rw-run').value = plan.run / 60;
      $('rw-walk').value = plan.walk / 60;
      $('rw-walk-min').value = Math.floor(plan.walkingPace / 60);
      $('rw-walk-sec').value = plan.walkingPace % 60;
      $('rw-stops').value = plan.stopped / 60;
      $('rw-unit').value = query.get('unit') === 'mi' ? 'mi' : 'km';
      plan.stops.forEach(stop => addStop(stop.km, stop.seconds));
    } else {
      addStop(20, 300);
    }
    labelStops();
    $('rw-add').addEventListener('click', () => {
      addStop('', '').focus();
      labelStops();
      update();
    });
    band.addEventListener('click', () => {
      if (band.hasAttribute('href')) document.dispatchEvent(new CustomEvent('mpk:action', {detail:{action:'open_pace_band'}}));
    });
  }

  function updateBand(target, run, walk, walkingPace, stopped, explicit) {
    const inputs = stopped ? Array.from(list.querySelectorAll('input')) : [];
    for (const input of inputs) input.setAttribute('aria-invalid', String(!input.validity.valid));
    const bad = inputs.find(input => !input.validity.valid);
    const stops = [];
    for (let i = 0; i < inputs.length; i += 2) {
      stops.push({km: inputs[i].valueAsNumber, seconds: inputs[i+1].valueAsNumber});
    }
    const sum = stops.reduce((total, stop) => total + stop.seconds, 0);
    const plan = {target, run, walk, walkingPace, stopped, stops};
    if (bad || sum !== stopped || !schedule(plan)) {
      $('rw-status').textContent = bad ? 'Enter a distance inside the race and a positive whole number of seconds for each stop.' :
        'Stops total ' + sum + ' seconds. Adjust the stops to match ' + stopped + ' seconds standing still.';
      if (explicit) (bad || inputs[1] || $('rw-add')).focus();
      return;
    }
    const params = new URLSearchParams({h:$('h').value, m:$('m').value, s:$('s').value, unit:$('rw-unit').value});
    writePlan(params, plan);
    $('rw-status').textContent = 'Band for ' + clock(target) + ' · ' + clock(stopped) + ' stopped. Checkpoints show arrival before any pause.';
    band.href = '/printable-pace-band/?' + params + '#generator';
    band.hidden = false;
  }
  function invalid(message, explicit, field) {
    $('rw-error').textContent = message;
    $('rw-error').hidden = false;
    $('rw-output').hidden = true;
    if (explicit && field) { field.setAttribute('aria-invalid', 'true'); field.focus(); }
  }
  function update(explicit = false) {
    if (band) {
      band.hidden = true;
      band.removeAttribute('href');
      $('rw-locations').hidden = $('rw-stops').valueAsNumber === 0;
    }
    fields.forEach(field => field.removeAttribute('aria-invalid'));
    const badGoal = goalFields.find(field => field.value.trim() === '' || !field.validity.valid);
    const target = Number($('h').value) * 3600 + Number($('m').value) * 60 + Number($('s').value);
    if (badGoal || !(target > 0 && target < 86400)) {
      $('rw-target').textContent = 'Enter a valid finish time above';
      invalid('Complete the finish target in the splits calculator above.', explicit, badGoal);
      return;
    }
    $('rw-target').textContent = clock(target);
    const badField = fields.find(field => field.value.trim() === '' || !field.validity.valid);
    if (badField) { invalid('Enter a value within the range shown for each interval, walking pace and stop allowance.', explicit, badField); return; }
    const run = Number($('rw-run').value) * 60;
    const walk = Number($('rw-walk').value) * 60;
    const stopped = Number($('rw-stops').value) * 60;
    const walkingPace = Number($('rw-walk-min').value) * 60 + Number($('rw-walk-sec').value);
    const moving = target - stopped;
    if (!(moving > 0 && walkingPace > 0)) {
      invalid('Stops must leave time to move, and walking pace must be greater than zero.', explicit, moving <= 0 ? $('rw-stops') : $('rw-walk-min'));
      return;
    }
    const plan = solveIntervals(moving, run, walk, walkingPace);
    if (!plan) {
      invalid('These intervals and walking pace leave no positive running distance. Change the settings or finish target.', explicit, $('rw-walk-min'));
      return;
    }
    const {cycles, partial, walkingTime, runningTime, walkingDistance, runningDistance, runningPace} = plan;
    if (band) updateBand(target, run, walk, walkingPace, stopped, explicit);
    $('rw-error').hidden = true;
    $('rw-output').hidden = false;
    $('rw-running-pace').textContent = pace(runningPace) + ' / km';
    $('rw-running-mile').textContent = pace(runningPace * 1.609344) + ' / mile';
    $('rw-running-time').textContent = clock(runningTime);
    $('rw-walking-time').textContent = clock(walkingTime);
    $('rw-running-distance').textContent = runningDistance.toFixed(3) + ' km';
    $('rw-walking-distance').textContent = walkingDistance.toFixed(3) + ' km';
    $('rw-moving-time').textContent = clock(moving);
    $('rw-stop-time').textContent = clock(stopped);
    $('rw-cycle-note').textContent = `${cycles} complete cycles${partial > 0 ? ' plus a partial final interval' : ''}, starting with a run. Stops pause the interval timer.`;
    $('rw-pace-note').textContent = runningPace >= walkingPace && walkingTime > 0 ?
      'At these settings the walking pace is faster than the required running pace. Check that the walking pace is realistic for your plan.' :
      'This is the running-interval pace needed by the arithmetic. It is faster than the overall race average when slower walking or stops are included.';
  }
  form.addEventListener('submit', event => {
    event.preventDefault(); update(true);
    if (!$('rw-output').hidden && (!band || !band.hidden)) document.dispatchEvent(new CustomEvent('mpk:action', {detail:{action:'calculate'}}));
  });
  form.addEventListener('input', () => update());
  document.getElementById('goal-form')?.addEventListener('input', () => update());
  document.addEventListener('mpk:action', event => { if (event.detail?.action === 'calculate') update(); });
  window.addEventListener('hashchange', () => queueMicrotask(() => update()));
  form.hidden = false;
  update();
})();

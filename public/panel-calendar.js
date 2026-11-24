import { stepDay } from './booking.js';
import { displayDate, field, html, icon, today } from './ui.js';

const weekdays = ['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'];
const asDate = (day) => new Date(day + 'T12:00:00Z');
const firstOfMonth = (day) => day.slice(0,7) + '-01';
const weekdayIndex = (day) => (asDate(day).getUTCDay() + 6) % 7;
const isCalendarDay = (day) => /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= '0001-01-01';
const arrowSteps = {ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
const monthArrowSteps = {ArrowLeft:-1,ArrowRight:1,ArrowUp:-3,ArrowDown:3,PageUp:-12,PageDown:12};
const monthLabels = Array.from({length:12},(_,month)=>displayDate(`2024-${String(month+1).padStart(2,'0')}-01`,{month:'long'}));
const lastMonth = 9999 * 12 - 1;
const monthValue = (index) => `${String(Math.floor(index/12)+1).padStart(4,'0')}-${String(index%12+1).padStart(2,'0')}`;

function shiftMonth(day, amount) {
  const date = asDate(firstOfMonth(day));
  date.setUTCMonth(date.getUTCMonth() + amount);
  const first = date.toISOString().slice(0,10);
  if (!isCalendarDay(first)) return null;
  date.setUTCMonth(date.getUTCMonth() + 1,0);
  return stepDay(first,Math.min(Number(day.slice(-2)),date.getUTCDate()) - 1);
}

function picker(input, {id,attribute,label,triggerLabel,previous,next}, content) {
  return `<div class="panel-date" ${attribute}>
    ${input}
    <button class="icon-btn panel-date-trigger" type="button" aria-label="${triggerLabel}" popovertarget="${id}" hidden>${icon('calendar',17)}</button>
    <div class="panel-calendar" id="${id}" popover="auto" role="dialog" aria-label="${html(label)}" hidden>
      <div class="panel-calendar-header">
        <button class="icon-btn" type="button" data-calendar-month="-1" aria-label="${previous}">${icon('left',17)}</button>
        <strong aria-live="polite" data-calendar-heading></strong>
        <button class="icon-btn" type="button" data-calendar-month="1" aria-label="${next}">${icon('right',17)}</button>
      </div>
      ${content}
    </div>
  </div>`;
}

export function panelDateField(day, {label,min=''}) {
  const input = field('Data','day','date',day,min ? `required min="${html(min)}"` : 'required');
  return picker(input,{id:'panel-date-picker',attribute:'data-panel-date',label,triggerLabel:'Abrir calendário',previous:'Mês anterior',next:'Próximo mês'},
    `<div class="panel-calendar-grid panel-calendar-weekdays" aria-hidden="true">${weekdays.map(day=>`<span>${day}</span>`).join('')}</div>
    <div class="panel-calendar-grid" role="group" aria-label="Dias do mês" data-calendar-days></div>`);
}

export function panelMonthField(month) {
  const input = field('Mês','finance-month','month',month,month === today().slice(0,7) ? 'required' : 'required data-filter-active');
  return picker(input,{id:'panel-month-picker',attribute:'data-panel-month',label:'Escolher mês dos lançamentos',triggerLabel:'Abrir seletor de mês',previous:'Ano anterior',next:'Próximo ano'},
    '<div class="panel-calendar-grid panel-month-grid" role="group" aria-label="Meses do ano"></div>');
}

function showPickerControls(container, popover, trigger) {
  container.classList.add('panel-date-enhanced');
  popover.hidden = false;
  trigger.hidden = false;
}

function chooseValue(input, value, popover, trigger) {
  input.value = value;
  input.dispatchEvent(new Event('input',{bubbles:true}));
  input.dispatchEvent(new Event('change',{bubbles:true}));
  popover.hidePopover();
  trigger.focus({preventScroll:true});
}

function calendarNavigationTransition(...elements) {
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let animations = [];
  return (direction = 0)=>{
    animations.forEach(animation=>animation.cancel());
    animations = [];
    if (!direction || reducedMotion.matches) return;
    const frames = [{opacity:.72,translate:`${direction*6}px`},{opacity:1,translate:'0px'}];
    animations = elements.map(element=>element.animate(frames,{duration:180,easing:'ease-out'}));
  };
}

export function initPanelCalendar(container) {
  const popover = container.querySelector('[popover]');
  if (typeof popover.showPopover !== 'function') return;
  const input = container.querySelector('input');
  const trigger = container.querySelector('[popovertarget]');
  const heading = popover.querySelector('[data-calendar-heading]');
  const days = popover.querySelector('[data-calendar-days]');
  const animateMonth = calendarNavigationTransition(heading,days);
  const previous = popover.querySelector('[data-calendar-month="-1"]');
  const next = popover.querySelector('[data-calendar-month="1"]');
  const canSelectDay = (day) => isCalendarDay(day) && day >= input.min;
  let focusedDay;

  function monthDayWithinRange(day, amount) {
    const nextDay = shiftMonth(day,amount);
    if (!nextDay || (input.min && firstOfMonth(nextDay) < firstOfMonth(input.min))) return null;
    return nextDay < input.min ? input.min : nextDay;
  }

  function renderDays() {
    const month = firstOfMonth(focusedDay);
    const now = today();
    heading.textContent = displayDate(month,{month:'long',year:'numeric'});
    previous.disabled = !monthDayWithinRange(focusedDay,-1);
    next.disabled = !monthDayWithinRange(focusedDay,1);
    const offset = weekdayIndex(month);
    days.innerHTML = Array.from({length:42},(_,index)=>{
      const day = stepDay(month,index - offset);
      if (!isCalendarDay(day)) return '<span></span>';
      const label = displayDate(day,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
      const available = canSelectDay(day);
      return `<button type="button" data-calendar-day="${day}" ${firstOfMonth(day) === month ? '' : 'data-other-month'} aria-label="${label}" aria-pressed="${available && day === input.value}" ${day === now ? 'aria-current="date"' : ''} ${day === focusedDay ? 'tabindex="0" autofocus' : 'tabindex="-1"'} ${available ? '' : 'disabled'}>${Number(day.slice(-2))}</button>`;
    }).join('');
  }

  function moveDay(target) {
    const previousMonth = firstOfMonth(focusedDay);
    const nextMonth = firstOfMonth(target);
    focusedDay = target;
    if (nextMonth === previousMonth) {
      days.querySelector('[tabindex="0"]').tabIndex = -1;
      days.querySelector(`[data-calendar-day="${target}"]`).tabIndex = 0;
      return;
    }
    renderDays();
    animateMonth(nextMonth > previousMonth ? 1 : -1);
  }

  popover.addEventListener('beforetoggle',({newState})=>{
    if (newState === 'closed') {
      days.querySelector('[aria-pressed="true"]:not([data-day-confirmed])')?.setAttribute('data-day-retained','');
      return;
    }
    animateMonth();
    const start = isCalendarDay(input.value) ? input.value : today();
    focusedDay = start < input.min ? input.min : start;
    renderDays();
  });
  popover.addEventListener('click',(event)=>{
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const {calendarDay,calendarMonth} = button.dataset;
    if (calendarDay) {
      days.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed','false');
      button.setAttribute('aria-pressed','true');
      button.dataset.dayConfirmed = event.detail === 0 ? 'keyboard' : '';
      chooseValue(input,calendarDay,popover,trigger);
    } else if (calendarMonth) {
      moveDay(monthDayWithinRange(focusedDay,Number(calendarMonth)));
      if (button.disabled) days.querySelector('[tabindex="0"]').focus({preventScroll:true});
    }
  });
  days.addEventListener('keydown',(event)=>{
    const day = event.target.dataset.calendarDay;
    if (!day) return;
    const {key} = event;
    let target = day;
    if (Object.hasOwn(arrowSteps,key)) target = stepDay(day,arrowSteps[key]);
    else if (key === 'Home' || key === 'End') target = stepDay(day,(key === 'End' ? 6 : 0) - weekdayIndex(day));
    else if (key === 'PageUp' || key === 'PageDown') target = monthDayWithinRange(day,key === 'PageUp' ? -1 : 1);
    else return;
    event.preventDefault();
    if (!target || !canSelectDay(target)) return;
    moveDay(target);
    days.querySelector('[tabindex="0"]').focus({preventScroll:true});
  });

  showPickerControls(container,popover,trigger);
}

export function initPanelMonthPicker(container) {
  const popover = container.querySelector('[popover]');
  if (typeof popover.showPopover !== 'function') return;
  const input = container.querySelector('input');
  const trigger = container.querySelector('[popovertarget]');
  const heading = popover.querySelector('[data-calendar-heading]');
  const previous = popover.querySelector('[data-calendar-month="-1"]');
  const next = popover.querySelector('[data-calendar-month="1"]');
  const months = popover.querySelector('.panel-month-grid');
  const animateYear = calendarNavigationTransition(heading,months);
  let focusedMonth;

  function renderMonths() {
    const yearStart = focusedMonth - focusedMonth%12;
    const current = today().slice(0,7);
    heading.textContent = Math.floor(yearStart/12)+1;
    previous.disabled = yearStart === 0;
    next.disabled = yearStart === lastMonth-11;
    months.innerHTML = monthLabels.map((label,index)=>{
      const month = yearStart+index;
      const value = monthValue(month);
      return `<button type="button" data-month-index="${month}" aria-pressed="${value === input.value}" ${value === current ? 'aria-current="date"' : ''} ${month === focusedMonth ? 'tabindex="0" autofocus' : 'tabindex="-1"'}>${label}</button>`;
    }).join('');
  }

  function moveMonth(target) {
    const previousMonth = focusedMonth;
    const direction = Math.sign(Math.floor(target/12) - Math.floor(previousMonth/12));
    focusedMonth = target;
    if (!direction) {
      months.children[previousMonth%12].tabIndex = -1;
      months.children[target%12].tabIndex = 0;
      return;
    }
    renderMonths();
    animateYear(direction);
  }

  const focusMonth = () => months.querySelector('[tabindex="0"]').focus({preventScroll:true});
  popover.addEventListener('beforetoggle',({newState})=>{
    if (newState === 'closed') {
      months.querySelector('[aria-pressed="true"]:not([data-month-confirmed])')?.setAttribute('data-month-retained','');
      return;
    }
    animateYear();
    const [year,month] = (input.value || today().slice(0,7)).split('-').map(Number);
    focusedMonth = Math.min((year-1)*12+month-1,lastMonth);
    renderMonths();
  });
  popover.addEventListener('click',(event)=>{
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const {monthIndex,calendarMonth} = button.dataset;
    if (monthIndex !== undefined) {
      months.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed','false');
      button.setAttribute('aria-pressed','true');
      button.dataset.monthConfirmed = event.detail === 0 ? 'keyboard' : '';
      chooseValue(input,monthValue(Number(monthIndex)),popover,trigger);
    } else if (calendarMonth) {
      moveMonth(focusedMonth+12*Number(calendarMonth));
      if (button.disabled) focusMonth();
    }
  });
  months.addEventListener('keydown',(event)=>{
    const {monthIndex} = event.target.dataset;
    if (monthIndex === undefined) return;
    const month = Number(monthIndex);
    const {key} = event;
    let target;
    if (Object.hasOwn(monthArrowSteps,key)) target = month+monthArrowSteps[key];
    else if (key === 'Home' || key === 'End') target = month-month%12+(key === 'End' ? 11 : 0);
    else return;
    event.preventDefault();
    if (target < 0 || target > lastMonth) return;
    moveMonth(target);
    focusMonth();
  });
  container.addEventListener('keydown',(event)=>{
    if (event.key !== 'Escape' || event.defaultPrevented || !popover.matches(':popover-open')) return;
    event.preventDefault();
    event.stopPropagation();
    popover.hidePopover();
    trigger.focus({preventScroll:true});
  });

  showPickerControls(container,popover,trigger);
}

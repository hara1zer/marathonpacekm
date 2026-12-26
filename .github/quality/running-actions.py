"""Run from repository root with Python Playwright and system Chromium."""
from pathlib import Path
from shutil import which
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

origin = 'https://running.test'
calc = 'pace_calculator_calculate'
band = 'pace_band_open'
printed = 'pace_band_print_intent'
phone = 'pace_band_phone_generation'


def serve(route):
    url = urlsplit(route.request.url)
    if url.netloc != 'running.test':
        return route.abort()
    path = Path(url.path.lstrip('/'))
    if path.is_dir():
        path = path / 'index.html'
    if path.is_file():
        return route.fulfill(path=path)
    route.abort()


def check(choice, width):
    page = browser.new_page(viewport=dict(width=width, height=850))
    page.route('**/*', serve)
    page.set_default_timeout(3500)
    page.add_init_script("""
        localStorage.setItem('mpkm_analytics_choice_v1', '%s');
        window.events = [];
        window.gtag = (kind, ...args) => {
            if (kind === 'event') events.push(args);
        };
        window.print = () => window.printed = true;
        window.open = () => null;
    """ % choice)

    def expect(*names):
        actual = page.evaluate('events.splice(0)')
        assert [a[0] for a in actual] == (list(names) if choice == 'allow' else []), actual
        for _, data in actual:
            assert data.pop('page_location') == origin + urlsplit(page.url).path
            assert data in ({}, {'output_type': 'phone_png'}, {'output_type': 'wrist'},
                            {'output_type': 'checkpoints'}), data

    for path, link in [('/', '#band-link'), ('/marathon-pace-calculator/', '#selectedBandLink')]:
        page.goto(origin + path + '?name=PrivateName')
        expect()
        page.click('#resetBtn')
        page.fill('#m', '65')
        page.click('#calcBtn')
        expect()
        page.fill('#m', '22')
        expect()
        page.click('#calcBtn')
        expect(calc)
        if path != '/':
            page.click('#printThisBtn')
            expect('pace_reference_print')
            for button in ['#pdfBtn', '#openShareBtn']:
                page.click(button)
                expect(band)
        page.eval_on_selector(link, "a => a.addEventListener('click', e => e.preventDefault())")
        page.click(link)
        expect(band)

    page.goto(origin + '/printable-pace-band/?name=PrivateName&autoPrint=1')
    page.wait_for_function('window.printed')
    expect()
    page.click('details.advanced-options > summary')
    page.select_option('#sheetDetail', 'all')
    expect()
    for button in ['#printBtn', '#printA4Btn']:
        page.evaluate('window.printed = false')
        page.click(button)
        page.wait_for_function('window.printed')
        expect(printed)
    with page.expect_download():
        page.click('#downloadBtn')
    expect(phone)
    page.evaluate('() => HTMLCanvasElement.prototype.toBlob = cb => { cb(null); window.failed = true }')
    page.click('#downloadBtn')
    page.wait_for_function('window.failed')
    expect()
    page.evaluate("() => { window.print = () => { window.threw = true; throw Error('mock print failure') } }")
    page.click('#printBtn')
    page.wait_for_function('window.threw')
    expect()
    page.close()
    print(choice, width, 'passed')


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=which('chromium'))
    check('allow', 1280)
    check('decline', 390)
    browser.close()

import { expect, test, type Locator } from '@playwright/test'

const foldSliderName = 'Geser lipatan dari jaring terbuka ke bangun tertutup'

const foldableNetShapes = [
  ['Kubus', 'cube'],
  ['Balok', 'rectangular-prism'],
  ['Prisma Segitiga', 'triangular-prism'],
  ['Prisma Segiempat', 'square-prism'],
  ['Limas Segiempat', 'square-pyramid'],
  ['Limas Segitiga', 'triangular-pyramid'],
  ['Tabung', 'cylinder'],
  ['Kerucut', 'cone'],
] as const

async function setFoldProgress(slider: Locator, value: number) {
  await slider.evaluate((element, nextValue) => {
    const input = element as HTMLInputElement
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
    descriptor?.set?.call(input, nextValue)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, String(value))
}

async function enterMeowMath(page: import('@playwright/test').Page, nickname = 'Dina') {
  await page.goto('/MeowMath/')
  await page.getByLabel('Nama panggilan').fill(nickname)
  await page.getByRole('button', { name: /Masuk ke Kota Mio/ }).click()
  await expect(page.getByRole('heading', { name: new RegExp(`Halo, ${nickname}`, 'i') })).toBeVisible()
}

async function enterArchitecture(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: /Studio Arsitek/ }).click()
  await expect(page.getByTestId('architecture-loading')).toBeVisible()
  await expect(page.getByTestId('architecture-loading')).toBeHidden({ timeout: 15_000 })
  await expect(page.getByTestId('architecture-unified-studio')).toBeVisible()
}

async function openFromMainMenu(page: import('@playwright/test').Page, name: RegExp) {
  await page.getByRole('button', { name: 'Kembali ke menu utama Kota Mio', exact: true }).click()
  if (name.test('CP')) await page.getByText('Tempat untuk pendamping').click()
  await page.getByRole('button', { name }).click()
}

test('menu utama memisahkan materi, kurikulum, dan jaring-jaring dengan jelas', async ({ page }) => {
  await enterMeowMath(page, 'Lia')
  await expect(page).toHaveTitle('MeowMath — Kota Mio')
  await expect(page.getByRole('heading', { name: 'Enam pintu Kota Mio' })).toBeVisible()
  await expect(page.locator('.main-menu-grid .main-menu-card b')).toHaveText([
    'Lihat bentuk', 'Buka dan lipat', 'Misi Kota Mio', 'Bangun kotamu',
  ])
  const manifest = await page.evaluate(async () => await (await fetch('manifest.webmanifest')).json())
  expect(manifest.name).toBe('MeowMath — Kota Mio')
  await expect(page.getByRole('button', { name: /Materi Bangun Ruang/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Jaring-jaring 3D/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Studio Arsitek/ })).toBeVisible()

  await page.getByRole('button', { name: /Materi Bangun Ruang/ }).click()
  await expect(page.getByRole('heading', { name: 'Materi Bangun Ruang' })).toBeVisible()
  await expect(page.locator('#resource-detail-heading')).toHaveText('Kubus')
  await expect(page.getByRole('tablist', { name: 'Pilih kelompok materi' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Prisma Segitiga sisi datar', exact: true })).toBeVisible()

  await openFromMainMenu(page, /Jaring-jaring 3D/)
  await expect(page.getByRole('heading', { name: 'Jaring-jaring bangun ruang' })).toBeVisible()
  const foldSlider = page.getByRole('slider', { name: foldSliderName, exact: true })
  await expect(foldSlider).toBeVisible()
  await expect(foldSlider).toHaveAttribute('min', '0')
  await expect(foldSlider).toHaveAttribute('max', '100')
  await expect(page.getByRole('heading', { name: /Langkah/i })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Lanjut/ })).toHaveCount(0)
  await expect(page.getByRole('radio', { name: /Susunan [AB]/ })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: /Lihat terbuka|Lipat pelan-pelan/ })).toHaveCount(0)

  await page.getByRole('tab', { name: 'Balok', exact: true }).click()
  await expect(page.getByRole('slider', { name: foldSliderName, exact: true })).toBeVisible()
  await expect(page.getByRole('radio', { name: /Susunan [AB]/ })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: /Lihat terbuka|Lipat pelan-pelan/ })).toHaveCount(0)

  await openFromMainMenu(page, /CP/)
  await expect(page.getByRole('heading', { name: 'Peta Belajar MeowMath' })).toBeVisible()
  await page.getByText('Dasar perjalanan').click()
  await expect(page.getByRole('heading', { name: /Capaian Pembelajaran Matematika Fase C/ })).toBeVisible()
  await page.getByText('Rute belajar MeowMath').click()
  await expect(page.getByText('TP-6', { exact: true })).toBeVisible()
})

test('materi dan semua jaring-jaring yang dapat dilipat memberi model 3D', async ({ page }) => {
  await enterMeowMath(page, 'Sita')

  await page.getByRole('button', { name: /Materi Bangun Ruang/ }).click()
  await expect(page.getByRole('button', { name: 'Prisma Segiempat sisi datar', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Limas Segitiga sisi datar', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Limas Segiempat sisi datar', exact: true }).click()
  await expect(page.getByTestId('solid-explorer-limas-segiempat')).toBeVisible()
  await page.getByRole('button', { name: 'Tampilkan Limas Segiempat dari arah atas', exact: true }).click()

  await openFromMainMenu(page, /Jaring-jaring 3D/)
  for (const [label, shape] of foldableNetShapes) {
    await page.getByRole('tab', { name: label, exact: true }).click()
    const foldSlider = page.getByRole('slider', { name: foldSliderName, exact: true })
    const foldedModel = page.getByTestId(`net-fold-3d-${shape}`)

    await expect(foldSlider).toBeVisible()
    await expect(foldSlider).toHaveAttribute('min', '0')
    await expect(foldSlider).toHaveAttribute('max', '100')
    await expect(foldSlider).toHaveValue('0')
    await expect(foldedModel).toBeVisible()

    await setFoldProgress(foldSlider, 100)
    await expect(foldSlider).toHaveValue('100')
    await expect(foldedModel).toHaveAttribute('data-fold-state', 'tertutup')
  }

  await page.getByRole('tab', { name: 'Tabung', exact: true }).click()
  const foldSlider = page.getByRole('slider', { name: foldSliderName, exact: true })
  await setFoldProgress(foldSlider, 50)
  await expect(foldSlider).toHaveValue('50')
  await expect(page.getByText('Lipatan 50%', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Lipatan 100%', { exact: true })).toHaveCount(0)
  await page.getByRole('tab', { name: 'Bola', exact: true }).click()
  await expect(page.getByText('Bola tidak punya jaring-jaring datar tepat')).toBeVisible()
  await expect(page.getByRole('slider', { name: foldSliderName, exact: true })).toHaveCount(0)
})

test('builder layar penuh menampilkan loading dan dapat menyimpan serta membuka karya lokal', async ({ page }) => {
  test.setTimeout(60_000)
  await enterMeowMath(page, 'Reno')
  await enterArchitecture(page)

  await expect(page.locator('.topbar')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Studio Arsitek Mio' })).toBeVisible()
  await expect(page.locator('.architecture-hotbar button')).toHaveCount(9)

  await page.getByRole('button', { name: 'Pilih Balok', exact: true }).click()
  const targetCoordinate = await page.locator('.architecture-game-readout strong').textContent()
  await page.locator('.architecture-place-button').click()
  await expect(page.getByRole('status')).toContainText(`Balok diletakkan di ${targetCoordinate}`)
  await page.getByRole('button', { name: 'Simpan', exact: true }).click()
  await page.getByRole('textbox', { name: 'Nama karya' }).fill('Menara Reno')
  await page.getByRole('button', { name: 'Simpan karya', exact: true }).click()

  await page.getByRole('button', { name: 'Menu ☰', exact: true }).click()
  await page.getByRole('button', { name: /Karya Saya/ }).click()
  await expect(page.locator('.architecture-gallery-open', { hasText: 'Menara Reno' })).toBeVisible()

  await page.reload()
  await expect(page.getByRole('heading', { name: /Halo, Reno/ })).toBeVisible()
  await enterArchitecture(page)
  await page.getByRole('button', { name: 'Menu ☰', exact: true }).click()
  await page.getByRole('button', { name: /Karya Saya/ }).click()
  await page.locator('.architecture-gallery-open', { hasText: 'Menara Reno' }).click()
  await page.getByRole('button', { name: 'Menu ☰', exact: true }).click()
  await page.getByRole('button', { name: /Bangunan di dunia/ }).click()
  await expect(page.getByRole('button', { name: `Pilih Balok di ${targetCoordinate}`, exact: true })).toBeVisible()
})

test('menu builder, koordinat, dan konfirmasi perubahan menjaga karya yang belum disimpan', async ({ page }) => {
  test.setTimeout(60_000)
  await enterMeowMath(page, 'Ayu')
  await enterArchitecture(page)
  for (const solid of ['Kubus', 'Balok', 'Prisma Segitiga', 'Prisma Segiempat', 'Limas Segiempat', 'Limas Segitiga', 'Tabung', 'Kerucut', 'Bola']) {
    await expect(page.getByRole('button', { name: `Pilih ${solid}`, exact: true })).toBeVisible()
  }

  await page.getByRole('button', { name: 'Menu ☰', exact: true }).click()
  await page.getByRole('button', { name: /Panduan/ }).click()
  await expect(page.getByRole('heading', { name: 'Panduan membangun' })).toBeVisible()
  await page.getByRole('button', { name: 'Tutup panel' }).click()

  await page.getByRole('button', { name: 'Pilih Bola', exact: true }).click()
  await page.getByRole('button', { name: /Ubah koordinat/ }).click()
  await expect(page.getByRole('button', { name: 'Koordinat X berikutnya', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Koordinat X berikutnya', exact: true }).click()
  await page.getByRole('button', { name: 'Letakkan bangun', exact: true }).click()
  await page.getByRole('button', { name: 'Selesai', exact: true }).click()
  await page.getByRole('button', { name: 'Kembali ke beranda' }).click()
  await expect(page.getByRole('heading', { name: 'Perubahan belum disimpan' })).toBeVisible()
  await page.getByRole('button', { name: 'Tetap membangun', exact: true }).click()
  await expect(page.getByTestId('architecture-unified-studio')).toBeVisible()
  await page.getByRole('button', { name: 'Kembali ke beranda' }).click()
  await page.getByRole('button', { name: 'Buang perubahan', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Enam pintu Kota Mio' })).toBeVisible()
})

test.describe('builder pada ponsel', () => {
  test.use({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })

  test('hotbar dapat digeser dan kontrol sentuh tidak menutupi hotbar', async ({ page }) => {
    test.setTimeout(60_000)
    await enterMeowMath(page, 'Nisa')
    await enterArchitecture(page)
    await expect(page.getByRole('button', { name: 'Maju' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Terbang naik' })).toBeVisible()
    const hotbar = page.locator('.architecture-hotbar')
    await expect(hotbar.locator('button')).toHaveCount(9)
    const dimensions = await hotbar.evaluate((element) => ({ client: element.clientWidth, scroll: element.scrollWidth }))
    expect(dimensions.scroll).toBeGreaterThan(dimensions.client)
    const positions = await page.evaluate(() => {
      const controls = document.querySelector('.architecture-touch-controls')!.getBoundingClientRect()
      const bar = document.querySelector('.architecture-hotbar')!.getBoundingClientRect()
      return { controlsBottom: controls.bottom, hotbarTop: bar.top }
    })
    expect(positions.controlsBottom).toBeLessThanOrEqual(positions.hotbarTop + 2)
    await hotbar.evaluate((element) => { element.scrollLeft = element.scrollWidth })
    await expect(page.getByRole('button', { name: 'Pilih Bola', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Menu ☰', exact: true }).click()
    await page.getByRole('button', { name: /Panduan/ }).click()
    await expect(page.getByText(/Geser dunia untuk melihat/)).toBeVisible()
  })
})

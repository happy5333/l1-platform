import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const mainPath = resolve(process.cwd(), 'src/main.ts')
const variablesPath = resolve(process.cwd(), 'src/assets/styles/variables.scss')
const manifestPath = resolve(process.cwd(), 'package.json')
const lockPath = resolve(process.cwd(), 'package-lock.json')

describe('统一主题入口', () => {
  it('只从锁定的主题包入口引入公共主题，不保留本地公共变量副本', () => {
    const source = readFileSync(mainPath, 'utf8')

    expect(source).toMatch(/import\s+['"]@happy5333\/suite-theme['"]/)
    expect(source).not.toContain('assets/styles/variables.scss')
    expect(existsSync(variablesPath)).toBe(false)

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'))
    const specification = 'git+ssh://git@github.com/happy5333/suite-theme.git#v0.1.0'
    expect(manifest.dependencies['@happy5333/suite-theme']).toBe(specification)
    expect(lock.packages[''].dependencies['@happy5333/suite-theme']).toBe(specification)
    expect(lock.packages['node_modules/@happy5333/suite-theme'].resolved).toBe(
      'git+ssh://git@github.com/happy5333/suite-theme.git#7ebecd0da9be59006c02094269a12870cf2f4188'
    )
  })

  it('应用与授权页面只消费公共主题变量，不新增主题版本或变量副本', () => {
    const files = [
      'src/views/AppListView.vue',
      'src/views/AppDetailView.vue',
      'src/components/AppFormDialog.vue',
      'src/components/AppGrantOpenDialog.vue',
      'src/components/TenantAppGrantDrawer.vue'
    ]

    for (const file of files) {
      const source = readFileSync(resolve(process.cwd(), file), 'utf8')
      expect(source).not.toContain(':root')
      expect(source).not.toContain('variables.scss')
      expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
      expect(source).toMatch(/var\(--/)
    }
  })
})

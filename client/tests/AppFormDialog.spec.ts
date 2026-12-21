import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { ElDialog, ElFormItem } from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AppFormDialog from '../src/components/AppFormDialog.vue'
import { t } from '../src/i18n'
import type { CreateAppInput } from '../src/types/app'

describe('AppFormDialog', () => {
  let wrapper: VueWrapper

  beforeEach(() => {
    wrapper?.unmount()
  })

  async function mountDialog(
    overrides: Partial<{
      submitting: boolean
      errorMessage: string
      fieldErrors: Partial<Record<'code' | 'name' | 'remark', string>>
    }> = {}
  ) {
    wrapper = mount(AppFormDialog, {
      props: {
        submitting: false,
        errorMessage: '',
        fieldErrors: {},
        ...overrides,
        visible: false
      },
      global: {
        stubs: { teleport: true }
      }
    })
    await wrapper.setProps({ visible: true })
    await flushPromises()
    return wrapper
  }

  async function waitForValidation() {
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 120))
    await flushPromises()
  }

  function inputValue(testId: string): string {
    return (wrapper.get(`[data-testid="${testId}"]`).element as HTMLInputElement).value
  }

  function lastSubmittedPayload(): CreateAppInput | undefined {
    const events = wrapper.emitted('submit')
    return events?.[events.length - 1]?.[0] as CreateAppInput | undefined
  }

  it('只包含编码、名称、备注三个字段，不提供状态等其他输入', async () => {
    await mountDialog()

    const items = wrapper.findAllComponents(ElFormItem)
    expect(items.map((item) => item.props('label'))).toEqual([
      t('app.form.code'),
      t('app.form.name'),
      t('app.form.remark')
    ])
    expect(items.map((item) => item.props('prop'))).toEqual(['code', 'name', 'remark'])
    expect(wrapper.find('[data-testid="app-code"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="app-name"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="app-remark"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="app-status"]').exists()).toBe(false)
    expect(wrapper.text()).toContain(t('app.form.title'))
  })

  it('前端校验必填、编码格式、名称与备注长度，校验失败不提交', async () => {
    await mountDialog()

    await wrapper.get('[data-testid="confirm-app"]').trigger('click')
    await waitForValidation()
    expect(wrapper.text()).toContain(t('app.validation.codeRequired'))
    expect(wrapper.text()).toContain(t('app.validation.nameRequired'))
    expect(wrapper.emitted('submit')).toBeUndefined()

    for (const invalidCode of ['a', 'Suite-BPC', '-abc', 'suite_bpc', 'suite bpc']) {
      await wrapper.get('[data-testid="app-code"]').setValue(invalidCode)
      await wrapper.get('[data-testid="app-name"]').setValue('BPC 预算平台')
      await wrapper.get('[data-testid="confirm-app"]').trigger('click')
      await flushPromises()
      expect(wrapper.text()).toContain(t('app.validation.codePattern'))
      expect(wrapper.emitted('submit')).toBeUndefined()
    }

    await wrapper.get('[data-testid="app-code"]').setValue('suite-bpc')
    await wrapper.get('[data-testid="app-name"]').setValue('   ')
    await wrapper.get('[data-testid="confirm-app"]').trigger('click')
    await waitForValidation()
    expect(wrapper.text()).toContain(t('app.validation.nameRequired'))
    expect(wrapper.emitted('submit')).toBeUndefined()

    await wrapper.get('[data-testid="app-name"]').setValue('n'.repeat(101))
    await wrapper.get('[data-testid="confirm-app"]').trigger('click')
    await waitForValidation()
    expect(wrapper.text()).toContain(t('app.validation.nameLength'))
    expect(wrapper.emitted('submit')).toBeUndefined()

    await wrapper.get('[data-testid="app-name"]').setValue('BPC 预算平台')
    await wrapper.get('[data-testid="app-remark"]').setValue('r'.repeat(501))
    await wrapper.get('[data-testid="confirm-app"]').trigger('click')
    await waitForValidation()
    expect(wrapper.text()).toContain(t('app.validation.remarkLength'))
    expect(wrapper.emitted('submit')).toBeUndefined()
  })

  it('合法输入提交时编码原样、名称与备注去除首尾空白', async () => {
    await mountDialog()

    await wrapper.get('[data-testid="app-code"]').setValue('suite-bpc')
    await wrapper.get('[data-testid="app-name"]').setValue('  BPC 预算平台  ')
    await wrapper.get('[data-testid="app-remark"]').setValue('  集团预算应用  ')
    await wrapper.get('[data-testid="confirm-app"]').trigger('click')
    await waitForValidation()

    expect(wrapper.emitted('submit')).toHaveLength(1)
    expect(lastSubmittedPayload()).toEqual({
      code: 'suite-bpc',
      name: 'BPC 预算平台',
      remark: '集团预算应用'
    })

    await wrapper.get('[data-testid="app-remark"]').setValue('   ')
    await wrapper.get('[data-testid="confirm-app"]').trigger('click')
    await waitForValidation()
    expect(lastSubmittedPayload()).toEqual({
      code: 'suite-bpc',
      name: 'BPC 预算平台',
      remark: ''
    })
  })

  it('提交中禁用输入与按钮、禁止关闭对话框且不会重复提交', async () => {
    await mountDialog()
    await wrapper.get('[data-testid="app-code"]').setValue('suite-bpc')
    await wrapper.get('[data-testid="app-name"]').setValue('BPC 预算平台')

    await wrapper.setProps({ submitting: true })
    await flushPromises()

    for (const testId of ['app-code', 'app-name', 'app-remark']) {
      expect(wrapper.get(`[data-testid="${testId}"]`).attributes('disabled')).toBeDefined()
    }
    const confirmButton = wrapper.get('[data-testid="confirm-app"]')
    expect(confirmButton.attributes('disabled')).toBeDefined()
    const cancelButton = wrapper.findAll('button').find((button) => button.text() === t('app.form.cancel'))
    expect(cancelButton?.attributes('disabled')).toBeDefined()

    const dialog = wrapper.findComponent(ElDialog)
    expect(dialog.props('closeOnClickModal')).toBe(false)
    expect(dialog.props('closeOnPressEscape')).toBe(false)
    expect(dialog.props('showClose')).toBe(false)

    await confirmButton.trigger('click')
    await flushPromises()
    expect(wrapper.emitted('submit')).toBeUndefined()
    expect(wrapper.emitted('update:visible')).toBeUndefined()
  })

  it('展示服务端错误与字段错误，保留输入且不自动改名，输入时发出 field-input', async () => {
    await mountDialog()
    await wrapper.get('[data-testid="app-code"]').setValue('suite-bpc')
    await wrapper.get('[data-testid="app-name"]').setValue('BPC 预算平台')
    await wrapper.get('[data-testid="app-remark"]').setValue('集团预算应用')

    await wrapper.setProps({
      errorMessage: t('app.errors.codeConflict'),
      fieldErrors: { code: t('app.errors.codeConflict') }
    })
    await flushPromises()

    expect(wrapper.text()).toContain(t('app.errors.codeConflict'))
    const codeItem = wrapper
      .findAllComponents(ElFormItem)
      .find((item) => item.props('prop') === 'code')
    expect(codeItem?.props('error')).toBe(t('app.errors.codeConflict'))
    expect(inputValue('app-code')).toBe('suite-bpc')
    expect(inputValue('app-name')).toBe('BPC 预算平台')
    expect(inputValue('app-remark')).toBe('集团预算应用')
    expect(wrapper.emitted('update:visible')).toBeUndefined()

    await wrapper.get('[data-testid="app-code"]').setValue('suite-bpc-v2')
    expect(wrapper.emitted('field-input')?.at(-1)).toEqual(['code'])
    await wrapper.get('[data-testid="app-name"]').setValue('BPC')
    expect(wrapper.emitted('field-input')?.at(-1)).toEqual(['name'])
    await wrapper.get('[data-testid="app-remark"]').setValue('备注')
    expect(wrapper.emitted('field-input')?.at(-1)).toEqual(['remark'])
  })

  it('取消发出 update:visible=false，closed 重置表单，再次打开清空输入', async () => {
    await mountDialog()
    await wrapper.get('[data-testid="app-code"]').setValue('suite-bpc')
    await wrapper.get('[data-testid="app-name"]').setValue('BPC 预算平台')
    await wrapper.get('[data-testid="app-remark"]').setValue('集团预算应用')

    const cancelButton = wrapper.findAll('button').find((button) => button.text() === t('app.form.cancel'))
    await cancelButton?.trigger('click')
    expect(wrapper.emitted('update:visible')?.at(-1)).toEqual([false])

    await wrapper.setProps({ visible: false })
    wrapper.findComponent(ElDialog).vm.$emit('closed')
    await flushPromises()
    expect(wrapper.emitted('closed')).toHaveLength(1)

    await wrapper.setProps({ visible: true })
    await flushPromises()
    expect(inputValue('app-code')).toBe('')
    expect(inputValue('app-name')).toBe('')
    expect(inputValue('app-remark')).toBe('')
  })
})

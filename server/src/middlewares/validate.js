import { errors } from '../utils/app-error.js'

export function validate(schema, property = 'body') {
  return (req, _res, next) => {
    const result = schema.safeParse(req[property])
    if (!result.success) {
      const fieldErrors = Object.create(null)
      const addIssue = (field, message) => {
        fieldErrors[field] ??= []
        if (!fieldErrors[field].includes(message)) fieldErrors[field].push(message)
      }
      for (const issue of result.error.issues) {
        if (issue.code === 'unrecognized_keys') {
          for (const key of issue.keys) addIssue(key, issue.message)
          continue
        }
        addIssue(issue.path.join('.') || '_form', issue.message)
      }
      next(errors.badRequest({ fieldErrors }))
      return
    }
    req[property] = result.data
    next()
  }
}

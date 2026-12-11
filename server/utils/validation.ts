import type { Request, Response } from 'express'
import { JSONPath } from 'jsonpath-plus'

import type { ErrorMessage, ErrorMessages, ErrorSummary, ErrorsAndUserInput } from '@approved-premises/ui'
import { SanitisedError } from '../sanitisedError'
import errorLookup from '../i18n/en/errors.json'
import { TaskListAPIError, ValidationError } from './errors'
import { validateReferer } from './viewUtils'

interface InvalidParams {
  propertyName: string
  errorType: string
}

export const firstFlashItem = (request: Request, key: string) => {
  const message = request.flash(key)
  return message ? message[0] : undefined
}

export const fetchErrorsAndUserInput = (request: Request): ErrorsAndUserInput => {
  const errors = firstFlashItem(request, 'errors') || {}
  const errorSummary = request.flash('errorSummary') || []
  const userInput = firstFlashItem(request, 'userInput') || {}
  const errorTitle = firstFlashItem(request, 'errorTitle')
  const errorStatusCode = firstFlashItem(request, 'errorStatusCode')

  return { errors, errorTitle, errorSummary, userInput, errorStatusCode }
}

export const catchAPIErrorOrPropogate = (request: Request, response: Response, error: SanitisedError | Error): void => {
  if (error instanceof TaskListAPIError) {
    request.flash('errors', {
      crn: errorMessage(error.field, error.message),
    })
    request.flash('errorSummary', [errorSummary(error.field, error.message)])

    response.redirect(validateReferer(request.headers.referer))
  } else {
    throw error
  }
}

export const catchValidationErrorOrPropogate = (
  request: Request,
  response: Response,
  error: SanitisedError | Error,
  redirectPath: string,
): void => {
  const errors = extractValidationErrors(error)

  if (typeof errors === 'string') {
    request.flash('errorSummary', { text: errors })
  } else {
    const errorMessages = generateErrorMessages(errors)
    const errorSummary = generateErrorSummary(errors)

    request.flash('errors', errorMessages)
    request.flash('errorSummary', errorSummary)
  }

  request.flash('userInput', request.body)

  response.redirect(redirectPath)
}

export const errorMessage = (field: string, text: string): ErrorMessage => {
  return {
    text,
    attributes: {
      [`data-cy-error-${field}`]: true,
    },
  }
}

export const errorSummary = (field: string, text: string): ErrorSummary => {
  return {
    text,
    href: `#${field}`,
  }
}

export const addErrorMessagesToFlash = (request: Request, key: string, message: string, statusCode?: string): void => {
  request.flash('errors', {
    [key]: errorMessage(key, message),
  })
  request.flash('errorSummary', [errorSummary(key, message)])
  request.flash('userInput', request.body)
  request.flash('errorStatusCode', statusCode)
}

export const generateErrorMessages = (errors: Record<string, string>): ErrorMessages => {
  return Object.keys(errors).reduce((obj, key) => {
    return {
      ...obj,
      [key]: errorMessage(key, errors[key]),
    }
  }, {})
}
const isErrorLookup = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const errorText = (error: InvalidParams): string => {
  const errors = JSONPath({ json: errorLookup, path: error.propertyName, wrap: false })
  if (!isErrorLookup(errors)) {
    throw new Error(`Cannot find a translation for an error at the path ${error.propertyName}`)
  }

  const text = errors[error.errorType]
  if (typeof text !== 'string' || !text) {
    throw new Error(
      `Cannot find a translation for an error at the path ${error.propertyName} with the type ${error.errorType}`,
    )
  }

  return text
}

const generateErrors = (params: Array<InvalidParams>): Record<string, string> => {
  return params.reduce((obj, error) => {
    const key = error.propertyName.split('.').slice(1).join('_')
    return {
      ...obj,
      [key]: errorText(error),
    }
  }, {})
}

const extractValidationErrors = (error: SanitisedError | Error) => {
  if ('data' in error) {
    if (Array.isArray(error.data['invalid-params']) && error.data['invalid-params'].length) {
      return generateErrors(error.data['invalid-params'] as InvalidParams[])
    }
    if (typeof error.data === 'object' && error.data !== null && 'detail' in error.data) {
      return error.data.detail as string
    }
    if (error instanceof ValidationError) {
      return error.data as Record<string, string>
    }
  }

  throw error
}

export const generateErrorSummary = (errors: Record<string, string>): Array<ErrorSummary> => {
  return Object.keys(errors).map(k => errorSummary(k, errors[k]))
}

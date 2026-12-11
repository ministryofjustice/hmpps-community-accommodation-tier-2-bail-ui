import { Request, Response } from 'express'
import { createMock } from '@golevelup/ts-jest'
import type { ErrorMessages, ErrorSummary } from '@approved-premises/ui'
import { SanitisedError } from 'server/sanitisedError'
import TaskListPage from 'server/form-pages/taskListPage'
import {
  addErrorMessagesToFlash,
  catchAPIErrorOrPropogate,
  catchValidationErrorOrPropogate,
  fetchErrorsAndUserInput,
  firstFlashItem,
} from './validation'
import { TaskListAPIError, ValidationError } from './errors'
import errorLookups from '../i18n/en/errors.json'
import { validateReferer } from './viewUtils'

jest.mock('./viewUtils')

jest.mock('../i18n/en/errors.json', () => {
  return {
    fundingSource: {
      empty: 'Select a funding source',
    },
    manualRoshInformation: {
      riskToChildren: {
        empty: 'Select the risk they pose to children',
      },
    },
  }
})

describe('catchValidationErrorOrPropogate', () => {
  const request = createMock<Request>({})
  const response = createMock<Response>()

  const expectedErrors = {
    fundingSource: { text: errorLookups.fundingSource.empty, attributes: { 'data-cy-error-fundingSource': true } },
  }

  const expectedErrorSummary = [{ text: errorLookups.fundingSource.empty, href: '#fundingSource' }]

  beforeEach(() => {
    request.body = {
      some: 'field',
    }
  })

  it('sets the errors and request body as flash messages and redirects back to the form', () => {
    const error = createMock<SanitisedError>({
      data: {
        'invalid-params': [
          {
            propertyName: '$.fundingSource',
            errorType: 'empty',
          },
        ],
      },
    })

    catchValidationErrorOrPropogate(request, response, error, 'some/url')

    expect(request.flash).toHaveBeenCalledWith('errors', expectedErrors)
    expect(request.flash).toHaveBeenCalledWith('errorSummary', expectedErrorSummary)
    expect(request.flash).toHaveBeenCalledWith('userInput', request.body)

    expect(response.redirect).toHaveBeenCalledWith('some/url')
  })

  it('sets a generic error and redirects back to the form', () => {
    const error = createMock<SanitisedError>({
      data: {
        detail: 'Some generic error',
        'invalid-params': [],
      },
    })

    catchValidationErrorOrPropogate(request, response, error, 'some/url')

    expect(request.flash).toHaveBeenCalledWith('errorSummary', { text: 'Some generic error' })
    expect(request.flash).toHaveBeenCalledWith('userInput', request.body)

    expect(response.redirect).toHaveBeenCalledWith('some/url')
  })

  it('looks up translations at nested paths', () => {
    const error = createMock<SanitisedError>({
      data: {
        'invalid-params': [{ propertyName: '$.manualRoshInformation.riskToChildren', errorType: 'empty' }],
      },
    })

    catchValidationErrorOrPropogate(request, response, error, 'some/url')

    expect(request.flash).toHaveBeenCalledWith('errors', {
      manualRoshInformation_riskToChildren: {
        text: 'Select the risk they pose to children',
        attributes: { 'data-cy-error-manualRoshInformation_riskToChildren': true },
      },
    })
  })

  it('gets errors from a ValidationError type', () => {
    const error = new ValidationError<TaskListPage>({
      data: {
        crn: 'You must enter a valid crn',
        error: 'You must enter a valid arrival date',
      },
    })

    catchValidationErrorOrPropogate(request, response, error, 'some/url')

    expect(request.flash).toHaveBeenCalledWith('errors', expectedErrors)
    expect(request.flash).toHaveBeenCalledWith('errorSummary', expectedErrorSummary)
    expect(request.flash).toHaveBeenCalledWith('userInput', request.body)

    expect(response.redirect).toHaveBeenCalledWith('some/url')
  })

  it('throws the error if the error is not the type we expect', () => {
    const err = new Error('Some unhandled error')
    err.name = 'SomeUnhandledError'
    err.stack = 'STACK_GOES_HERE'

    const result = () => catchValidationErrorOrPropogate(request, response, err, 'some/url')

    expect(result).toThrow(err)
    expect(result).toThrow(
      expect.objectContaining({
        message: 'Some unhandled error',
        name: 'SomeUnhandledError',
        stack: 'STACK_GOES_HERE',
      }),
    )
  })

  it('throws an error if the property is not found in the error lookup', () => {
    const error = createMock<SanitisedError>({
      data: {
        'invalid-params': [
          {
            propertyName: '$.foo',
            errorType: 'bar',
          },
        ],
      },
    })

    expect(() => catchValidationErrorOrPropogate(request, response, error, 'some/url')).toThrow(
      'Cannot find a translation for an error at the path $.foo',
    )
  })

  it('throws an error if the error type is not found in the error lookup', () => {
    const error = createMock<SanitisedError>({
      data: {
        'invalid-params': [
          {
            propertyName: '$.fundingSource',
            errorType: 'invalid',
          },
        ],
      },
    })

    expect(() => catchValidationErrorOrPropogate(request, response, error, 'some/url')).toThrow(
      'Cannot find a translation for an error at the path $.fundingSource with the type invalid',
    )
  })

  it.each([
    ['$.fundingSource.empty', 'empty', 'Cannot find a translation for an error at the path $.fundingSource.empty'],
    [
      '$.manualRoshInformation',
      'riskToChildren',
      'Cannot find a translation for an error at the path $.manualRoshInformation with the type riskToChildren',
    ],
  ])('throws an error when the translation at %s is not a string', (propertyName, errorType, message) => {
    const error = createMock<SanitisedError>({
      data: { 'invalid-params': [{ propertyName, errorType }] },
    })

    expect(() => catchValidationErrorOrPropogate(request, response, error, 'some/url')).toThrow(message)
  })
})

describe('catchAPIErrorOrPropogate', () => {
  const request = createMock<Request>({ headers: { referer: 'foo/bar' } })
  const response = createMock<Response>()

  it('populates the error and redirects to the previous page if the API finds an error', () => {
    const error = new TaskListAPIError('some message', 'field')
    ;(validateReferer as jest.MockedFunction<typeof validateReferer>).mockReturnValue('some-validated-referer')

    catchAPIErrorOrPropogate(request, response, error)

    expect(request.flash).toHaveBeenCalledWith('errors', {
      crn: { text: error.message, attributes: { 'data-cy-error-field': true } },
    })
    expect(request.flash).toHaveBeenCalledWith('errorSummary', [
      {
        text: error.message,
        href: `#${error.field}`,
      },
    ])

    expect(validateReferer).toHaveBeenCalledWith(request.headers.referer)
    expect(response.redirect).toHaveBeenCalledWith('some-validated-referer')
  })

  it('throws the error if not of type TaskListAPIError', () => {
    const error = Error('some unhandled error')

    const result = () => catchAPIErrorOrPropogate(request, response, error)

    expect(result).toThrow(error)
  })
})

describe('fetchErrorsAndUserInput', () => {
  const flash = jest.fn()
  const request = createMock<Request>({ flash })

  let errors: ErrorMessages
  let userInput: Record<string, unknown>
  let errorSummary: ErrorSummary
  let errorTitle: string
  let errorStatusCode: string

  beforeEach(() => {
    flash.mockImplementation((message: string) => {
      return {
        errors: [errors],
        userInput: [userInput],
        errorSummary,
        errorTitle: [errorTitle],
        errorStatusCode: [errorStatusCode],
      }[message]
    })
  })

  it('returns default values if there is nothing present', () => {
    const result = fetchErrorsAndUserInput(request)

    expect(result).toEqual({
      errors: {},
      errorSummary: [],
      userInput: {},
      errorTitle: undefined,
      errorStatusCode: undefined,
    })
  })

  it('fetches the values from the flash', () => {
    errors = createMock<ErrorMessages>()
    errorSummary = createMock<ErrorSummary>()
    userInput = { foo: 'bar' }
    errorTitle = 'Some title'
    errorStatusCode = '404'

    const result = fetchErrorsAndUserInput(request)

    expect(result).toEqual({ errors, errorSummary, userInput, errorTitle, errorStatusCode })
  })
})

describe('firstFlashItem', () => {
  describe('when there is an item', () => {
    it('returns the first flash item', () => {
      const flashMessage = 'flash message'
      const request = createMock<Request>({ flash: jest.fn().mockReturnValue([flashMessage]) })

      const result = firstFlashItem(request, 'key')

      expect(result).toBe(flashMessage)
    })
  })

  describe('when there is nothing in the flash', () => {
    it('returns undefined', () => {
      const request = createMock<Request>({ flash: jest.fn().mockReturnValue(null) })

      const result = firstFlashItem(request, 'key')

      expect(result).toBe(undefined)
    })
  })
})

describe('addErrorMessagesToFlash', () => {
  it('adds error messages to flash object', () => {
    const key = 'name'
    const message = 'Please enter a name'
    const errorStatusCode = '404'

    const request = createMock<Request>({})
    request.body = { field: 'value' }

    addErrorMessagesToFlash(request, key, message, errorStatusCode)

    expect(request.flash).toHaveBeenCalledWith('errors', {
      [key]: {
        attributes: {
          'data-cy-error-name': true,
        },
        text: 'Please enter a name',
      },
    })
    expect(request.flash).toHaveBeenCalledWith('errorSummary', [{ href: '#name', text: 'Please enter a name' }])
    expect(request.flash).toHaveBeenCalledWith('userInput', { field: 'value' })
    expect(request.flash).toHaveBeenCalledWith('errorStatusCode', '404')
  })
})

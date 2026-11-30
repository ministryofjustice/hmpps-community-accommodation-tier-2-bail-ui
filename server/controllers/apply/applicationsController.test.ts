import type { NextFunction, Request, RequestHandler, Response } from 'express'
import { DeepMocked, createMock } from '@golevelup/ts-jest'
import { Cas2Application as Application, Cas2ApplicationSummaryDto } from '@approved-premises/api'
import {
  NewCohortApplicationOrigin,
  ApplicationDocument,
  BailApplicationOrigin,
  ErrorsAndUserInput,
  GroupedApplications,
  PaginatedResponse,
} from '@approved-premises/ui'
import createHttpError from 'http-errors'

import { faker } from '@faker-js/faker'
import { getPage } from '../../utils/applications/getPage'
import TaskListPage from '../../form-pages/taskListPage'
import {
  applicationFactory,
  applicationSummaryFactory,
  personFactory,
  applicationNoteFactory,
} from '../../testutils/factories'
import {
  addErrorMessagesToFlash,
  catchValidationErrorOrPropogate,
  errorMessage,
  fetchErrorsAndUserInput,
} from '../../utils/validation'
import ApplicationsController from './applicationsController'
import { PersonService, ApplicationService, SubmittedApplicationService } from '../../services'
import paths from '../../paths/apply'
import { buildDocument, filterDocumentToApplicableTasks } from '../../utils/applications/documentUtils'
import config from '../../config'
import { showMissingRequiredTasksOrTaskList, generateSuccessMessage } from '../../utils/applications/utils'
import TaskListService from '../../services/taskListService'
import { getApplicationSummaryData } from '../../utils/getApplicationSummaryData'

jest.mock('../../utils/validation')
jest.mock('../../services/taskListService')
jest.mock('../../utils/applications/getPage')
jest.mock('../../utils/applications/documentUtils')
jest.mock('../../utils/applications/utils')
jest.mock('../../utils/viewUtils')

describe('applicationsController', () => {
  const token = 'SOME_TOKEN'

  let request: DeepMocked<Request> = createMock<Request>({ user: { token } })
  let response: DeepMocked<Response> = createMock<Response>({})
  const next: DeepMocked<NextFunction> = jest.fn()

  const personService = createMock<PersonService>({})
  const applicationService = createMock<ApplicationService>({})
  const submittedApplicationService = createMock<SubmittedApplicationService>({})

  let applicationsController: ApplicationsController

  const applications = { inProgress: applicationSummaryFactory.buildList(3), submitted: [] } as GroupedApplications

  const prisonApplications = {
    data: applicationSummaryFactory.buildList(3),
    pageNumber: '1',
    totalPages: '1',
    totalResults: '3',
    pageSize: '10',
  } as PaginatedResponse<Cas2ApplicationSummaryDto>

  applicationService.getAllForLoggedInUser.mockResolvedValue(applications)

  applicationService.getAllByPrison.mockResolvedValue(prisonApplications)

  applicationService.getAllByOrigin.mockResolvedValue(prisonApplications)

  beforeEach(() => {
    applicationsController = new ApplicationsController(
      personService,
      applicationService,
      submittedApplicationService,
      {
        personService,
        applicationService,
      },
    )

    request = createMock<Request>({
      user: { token },
      headers: {
        referer: 'some-referer/',
      },
    })
    response = createMock<Response>({})
  })

  describe('index', () => {
    const priorConfigFlags = { ...config.flags }

    afterAll(() => {
      config.flags = priorConfigFlags
    })

    beforeEach(() => {
      response = createMock<Response>({
        locals: { user: { userRoles: ['CAS2_PRISON_BAIL_REFERRER'] } },
      })
      ;(fetchErrorsAndUserInput as jest.Mock).mockImplementation(() => {
        return { errors: {}, errorSummary: [], userInput: {} }
      })
    })

    it('renders existing applications', async () => {
      config.flags.cas2IsrEnabled = false

      const requestHandler = applicationsController.index()

      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/index', {
        errors: {},
        errorSummary: [],
        applications,
        pageHeading: 'Applications',
        showPrisonDashboard: true,
        newApplicationPath: paths.applications.beforeYouStart({}),
      })
    })

    it('links the start a new application button to the new cohorts flow when the ISR flag is enabled', async () => {
      config.flags.cas2IsrEnabled = true

      const requestHandler = applicationsController.index()

      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith(
        'applications/index',
        expect.objectContaining({
          newApplicationPath: paths.applications.newCohorts.applicationOrigin({}),
        }),
      )
    })

    it('links the start a new application button to the bail flow when the ISR flag is disabled', async () => {
      config.flags.cas2IsrEnabled = false

      const requestHandler = applicationsController.index()

      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith(
        'applications/index',
        expect.objectContaining({
          newApplicationPath: paths.applications.beforeYouStart({}),
        }),
      )
    })
  })

  describe('prisonApplications', () => {
    it('renders the prison applications page', async () => {
      request = createMock<Request>({
        user: { token },
        headers: {
          referer: 'some-referer/',
        },
        query: {
          page: '1',
        },
      })

      const requestHandler = applicationsController.prisonApplications()

      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/prison-applications', {
        pageHeading: 'All CAS2 prison bail applications',
        applications: prisonApplications.data,
        hrefPrefix: '/applications/prison?',
        pageNumber: 1,
        totalPages: 1,
      })
    })

    it('renders the prison applications page when the user has searched for a noms number', async () => {
      request = createMock<Request>({
        user: { token },
        headers: {
          referer: 'some-referer/',
        },
        query: {
          page: '1',
          crnOrNomsNumber: 'A1234BC',
        },
      })

      const requestHandler = applicationsController.prisonApplications()

      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/prison-applications', {
        pageHeading: 'All CAS2 prison bail applications',
        applications: prisonApplications.data,
        hrefPrefix: '/applications/prison?crnOrNomsNumber=A1234BC&',
        pageNumber: 1,
        totalPages: 1,
        crnOrNomsNumber: 'A1234BC',
      })
    })
  })

  describe('show', () => {
    describe('when application is submitted', () => {
      it('renders the submitted view, filtering the document to applicable tasks', async () => {
        const submittedApplication = applicationFactory.build({ submittedAt: new Date().toISOString() })
        applicationService.findApplication.mockResolvedValue(submittedApplication)

        const filteredDocument: ApplicationDocument = { sections: [] }
        ;(filterDocumentToApplicableTasks as jest.Mock).mockReturnValue(filteredDocument)

        const requestHandler = applicationsController.show()
        await requestHandler(request, response, next)

        expect(filterDocumentToApplicableTasks).toHaveBeenCalledWith(submittedApplication)

        const expectedSummary = getApplicationSummaryData('referrerSubmission', submittedApplication)

        expect(response.render).toHaveBeenCalledWith('applications/show', {
          application: { ...submittedApplication, document: filteredDocument },
          summary: expectedSummary,
        })
      })
    })

    describe('when application is not submitted', () => {
      it('calls showMissingRequiredTasksOrTaskList', async () => {
        ;(showMissingRequiredTasksOrTaskList as jest.Mock).mockImplementation(jest.fn())
        const unsubmittedApplication = applicationFactory.build({})
        applicationService.findApplication.mockResolvedValue(unsubmittedApplication)

        const requestHandler = applicationsController.show()
        await requestHandler(request, response, next)

        expect(showMissingRequiredTasksOrTaskList).toHaveBeenCalledWith(request, response, unsubmittedApplication)
      })
    })
  })

  describe('overview', () => {
    const priorConfigFlags = config.flags

    afterAll(() => {
      config.flags = priorConfigFlags
    })

    const submittedApplication = applicationFactory.build({
      person: personFactory.build({ name: 'Roger Smith' }),
      submittedAt: '2024-02-05',
    })

    it('renders the overview page', async () => {
      ;(fetchErrorsAndUserInput as jest.Mock).mockImplementation(() => {
        return { errors: {}, errorSummary: [], userInput: {} }
      })

      applicationService.findApplication.mockResolvedValue(submittedApplication)

      const requestHandler = applicationsController.overview()
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/overview', {
        application: submittedApplication,
        status: 'Received',
        pageHeading: 'Overview of application',
        errors: {},
        errorSummary: [],
      })
    })

    it('redirects to application show page if application has not been submitted', async () => {
      const application = applicationFactory.build({
        person: personFactory.build({ name: 'Roger Smith' }),
      })

      applicationService.findApplication.mockResolvedValue(application)

      const requestHandler = applicationsController.overview()
      await requestHandler(request, response, next)

      expect(response.redirect).toHaveBeenCalledWith(
        paths.applications.show({
          id: application.id,
        }),
      )
    })
  })

  describe('ineligible', () => {
    it('renders the ineligible page', async () => {
      const application = applicationFactory.build({
        person: personFactory.build({ name: 'Roger Smith' }),
      })

      const panelText = `Roger Smith is not eligible for CAS2 for bail accommodation`
      const changeAnswerPath = paths.applications.pages.show({
        id: application.id,
        task: 'confirm-eligibility',
        page: 'confirm-eligibility',
      })
      const newApplicationPath = paths.applications.applicationOrigin({})

      applicationService.findApplication.mockResolvedValue(application)

      const requestHandler = applicationsController.ineligible()
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/ineligible', {
        application,
        panelText,
        changeAnswerPath,
        newApplicationPath,
      })
    })
  })

  describe('create', () => {
    it('redirects to the new applications page on success', async () => {
      request.body = {
        crn: 'crn123',
        prisonNumber: 'prisonNumber123',
        applicationOrigin: 'prisonBail' as BailApplicationOrigin,
      }

      applicationService.createApplication.mockResolvedValue({ id: 'application-id' } as Application)

      const requestHandler = applicationsController.create()
      await requestHandler(request, response, next)

      expect(response.redirect).toHaveBeenCalledWith(paths.applications.show({ id: 'application-id' }))
    })

    describe('when an error occurs', () => {
      describe('when the applicationOrigin is not known', () => {
        it('redirects to the application origin page', async () => {
          request.body = {
            crn: 'crn123',
            prisonNumber: 'prisonNumber123',
            applicationOrigin: null,
          }

          const requestHandler = applicationsController.create()

          const err = createHttpError(500)

          applicationService.createApplication.mockImplementation(() => {
            throw err
          })

          await requestHandler(request, response, next)

          expect(addErrorMessagesToFlash).toHaveBeenCalledWith(
            request,
            'applicationOrigin',
            'There was an error creating the application, please try again.',
          )

          expect(response.redirect).toHaveBeenCalledWith(paths.applications.applicationOrigin({}))
        })
      })
      describe('when the applicationOrigin is "prisonBail"', () => {
        it('handles a not found error if person not found', async () => {
          request.body = {
            crn: 'crn123',
            prisonNumber: 'prisonNumber123',
            applicationOrigin: 'prisonBail' as BailApplicationOrigin,
          }

          const requestHandler = applicationsController.create()

          const err = createHttpError(404)

          applicationService.createApplication.mockImplementation(() => {
            throw err
          })

          await requestHandler(request, response, next)

          expect(addErrorMessagesToFlash).toHaveBeenCalledWith(
            request,
            'prisonNumber',
            'No person found for prison number prisonNumber123, please try another number.',
          )

          expect(response.redirect).toHaveBeenCalledWith(paths.applications.searchByPrisonNumber({}))
        })

        it('handles a forbidden error if person forbidden', async () => {
          request.body = {
            crn: 'crn123',
            prisonNumber: 'prisonNumber123',
            applicationOrigin: 'prisonBail' as BailApplicationOrigin,
          }

          const requestHandler = applicationsController.create()

          const err = createHttpError(403)

          applicationService.createApplication.mockImplementation(() => {
            throw err
          })

          await requestHandler(request, response, next)

          expect(addErrorMessagesToFlash).toHaveBeenCalledWith(
            request,
            'prisonNumber',
            'You do not have permission to access the prison number prisonNumber123, please try another number.',
          )

          expect(response.redirect).toHaveBeenCalledWith(paths.applications.searchByPrisonNumber({}))
        })

        it('throws a generic error if createApplication returns server error', async () => {
          request.body = {
            crn: 'crn123',
            prisonNumber: 'prisonNumber123',
            applicationOrigin: 'prisonBail' as BailApplicationOrigin,
          }

          const requestHandler = applicationsController.create()

          const err = createHttpError(500)

          applicationService.createApplication.mockImplementation(() => {
            throw err
          })

          await requestHandler(request, response, next)

          expect(addErrorMessagesToFlash).toHaveBeenCalledWith(
            request,
            'prisonNumber',
            'There was an error creating the application, please try again.',
          )

          expect(response.redirect).toHaveBeenCalledWith(paths.applications.searchByPrisonNumber({}))
        })
      })

      describe('when the applicationOrigin is "courtBail"', () => {
        it('handles a not found error if person not found', async () => {
          request.body = {
            crn: 'crn123',
            prisonNumber: 'prisonNumber123',
            applicationOrigin: 'courtBail' as BailApplicationOrigin,
          }

          const requestHandler = applicationsController.create()

          const err = createHttpError(404)

          applicationService.createApplication.mockImplementation(() => {
            throw err
          })

          await requestHandler(request, response, next)

          expect(addErrorMessagesToFlash).toHaveBeenCalledWith(
            request,
            'crn',
            'No person found for CRN crn123, please try another number.',
          )

          expect(response.redirect).toHaveBeenCalledWith(paths.applications.searchByCrn({}))
        })

        it('handles a forbidden error if person forbidden', async () => {
          request.body = {
            crn: 'crn123',
            prisonNumber: 'prisonNumber123',
            applicationOrigin: 'courtBail' as BailApplicationOrigin,
          }

          const requestHandler = applicationsController.create()

          const err = createHttpError(403)

          applicationService.createApplication.mockImplementation(() => {
            throw err
          })

          await requestHandler(request, response, next)

          expect(addErrorMessagesToFlash).toHaveBeenCalledWith(
            request,
            'crn',
            'You do not have permission to access the CRN crn123, please try another number.',
          )

          expect(response.redirect).toHaveBeenCalledWith(paths.applications.searchByCrn({}))
        })

        it('throws a generic error if createApplication returns server error', async () => {
          request.body = {
            crn: 'crn123',
            prisonNumber: 'prisonNumber123',
            applicationOrigin: 'courtBail' as BailApplicationOrigin,
          }

          const requestHandler = applicationsController.create()

          const err = createHttpError(500)

          applicationService.createApplication.mockImplementation(() => {
            throw err
          })

          await requestHandler(request, response, next)

          expect(addErrorMessagesToFlash).toHaveBeenCalledWith(
            request,
            'crn',
            'There was an error creating the application, please try again.',
          )

          expect(response.redirect).toHaveBeenCalledWith(paths.applications.searchByCrn({}))
        })
      })
    })
  })

  describe('beforeYouStart', () => {
    it('renders the before-you-start template', async () => {
      const requestHandler = applicationsController.beforeYouStart()
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/before-you-start', {
        heading: 'Apply for short-term accommodation (CAS2)',
        backUrl: paths.applications.newCohorts.applicationOrigin({}),
        nextUrl: paths.applications.newCohorts.searchByCrn({}),
      })
    })
  })

  describe('beforeYouStartBail', () => {
    it('renders the before-you-start-bail template for the legacy bail application', async () => {
      const requestHandler = applicationsController.beforeYouStartBail({ newCohorts: false })
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/before-you-start-bail', {
        heading: 'Apply for CAS2 for bail',
        nextUrl: paths.applications.applicationOrigin({}),
      })
    })

    it('renders the before-you-start-bail template for bail for the new cohorts flow', async () => {
      const requestHandler = applicationsController.beforeYouStartBail({ newCohorts: true })
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/before-you-start-bail', {
        heading: 'Apply for short-term accommodation (CAS2) for bail',
        backUrl: paths.applications.newCohorts.applicationOrigin({}),
        nextUrl: paths.applications.newCohorts.bail.applicationOrigin({}),
      })
    })
  })

  describe('applicationOrigin', () => {
    it('renders the enter application origin template', async () => {
      ;(fetchErrorsAndUserInput as jest.Mock).mockImplementation(() => {
        return { errors: {}, errorSummary: [], userInput: {} }
      })

      const requestHandler = applicationsController.applicationOrigin()
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/application-origin', {
        errors: {},
        errorSummary: [],
        pageHeading: 'Are you applying for someone who is seeking bail?',
        backUrl: '/',
      })
    })

    it('renders the form with errors and user input if an error has been sent to the flash', async () => {
      const errorsAndUserInput = createMock<ErrorsAndUserInput>()
      ;(fetchErrorsAndUserInput as jest.Mock).mockReturnValue(errorsAndUserInput)

      const requestHandler = applicationsController.applicationOrigin()
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/application-origin', {
        pageHeading: 'Are you applying for someone who is seeking bail?',
        errors: errorsAndUserInput.errors,
        errorSummary: errorsAndUserInput.errorSummary,
        ...errorsAndUserInput.userInput,
        backUrl: '/',
      })
    })
  })

  describe('bailApplicationOrigin', () => {
    beforeEach(() => {
      ;(fetchErrorsAndUserInput as jest.Mock).mockImplementation(() => {
        return { errors: {}, errorSummary: [], userInput: {} }
      })
    })

    describe.each([
      ['existing', false, paths.applications.beforeYouStart({}), paths.applications.selectApplicationOrigin({})],
      [
        'new cohorts',
        true,
        paths.applications.newCohorts.bail.beforeYouStart({}),
        paths.applications.newCohorts.bail.selectApplicationOrigin({}),
      ],
    ])('when using the %s bail route', (name: string, newCohorts: boolean, backUrl: string, nextUrl: string) => {
      let requestHandler: RequestHandler

      beforeEach(() => {
        requestHandler = applicationsController.bailApplicationOrigin({ newCohorts })
      })

      it(`renders the ${name} bail application origin template`, async () => {
        await requestHandler(request, response, next)

        expect(response.render).toHaveBeenCalledWith('applications/bail-application-origin', {
          backUrl,
          nextUrl,
          errors: {},
          errorSummary: [],
        })
      })

      it(`renders the ${name} bail form with errors and user input if an error has been sent to the flash`, async () => {
        const errorsAndUserInput = createMock<ErrorsAndUserInput>()
        ;(fetchErrorsAndUserInput as jest.Mock).mockReturnValue(errorsAndUserInput)

        await requestHandler(request, response, next)

        expect(response.render).toHaveBeenCalledWith('applications/bail-application-origin', {
          backUrl,
          nextUrl,
          errors: errorsAndUserInput.errors,
          errorSummary: errorsAndUserInput.errorSummary,
          ...errorsAndUserInput.userInput,
        })
      })
    })
  })

  describe('selectApplicationOrigin', () => {
    it('redirects to the new cohorts select application type page when application origin is not selected', async () => {
      request.body = {
        applicationOrigin: null,
      }

      const requestHandler = applicationsController.selectApplicationOrigin()
      await requestHandler(request, response, next)

      expect(response.redirect).toHaveBeenCalledWith(paths.applications.newCohorts.applicationOrigin({}))
    })

    it('redirects to the bail before-you-start page when application origin is bail', async () => {
      request.body = {
        applicationOrigin: 'bail' as NewCohortApplicationOrigin,
      }

      const requestHandler = applicationsController.selectApplicationOrigin()
      await requestHandler(request, response, next)

      expect(response.redirect).toHaveBeenCalledWith(paths.applications.newCohorts.bail.beforeYouStart({}))
    })

    it('redirects to the new cohorts before-you-start page when application origin is other', async () => {
      request.body = {
        applicationOrigin: 'other' as NewCohortApplicationOrigin,
      }

      const requestHandler = applicationsController.selectApplicationOrigin()
      await requestHandler(request, response, next)

      expect(response.redirect).toHaveBeenCalledWith(paths.applications.newCohorts.beforeYouStart({}))
    })

    it('redirects back to the application origin view with an error when no origin is selected', async () => {
      request.body = {
        applicationOrigin: '',
      }

      const requestHandler = applicationsController.selectApplicationOrigin()
      await requestHandler(request, response, next)

      expect(response.redirect).toHaveBeenCalledWith(paths.applications.newCohorts.applicationOrigin({}))
    })
  })

  describe('selectBailApplicationOrigin', () => {
    beforeEach(() => {
      response = createMock<Response>({
        locals: { user: { userRoles: ['CAS2_COURT_BAIL_REFERRER', 'CAS2_PRISON_BAIL_REFERRER'] } },
      })
    })

    it('redirects to the select application type page when application origin is not selected', async () => {
      request.body = {
        applicationOrigin: null,
      }

      const requestHandler = applicationsController.selectBailApplicationOrigin({ newCohorts: false })
      await requestHandler(request, response, next)

      expect(response.redirect).toHaveBeenCalledWith(paths.applications.applicationOrigin({}))
    })

    it.each([
      ['existing', false, paths.applications.searchByPrisonNumber({})],
      ['new cohort', true, paths.applications.newCohorts.bail.searchByPrisonNumber({})],
    ])(
      'redirects to the %s searchByPrisonNumber page when application origin is prisonBail',
      async (_name: string, newCohorts: boolean, redirectUrl: string) => {
        request.body = { applicationOrigin: 'prisonBail' as BailApplicationOrigin }

        const requestHandler = applicationsController.selectBailApplicationOrigin({ newCohorts })
        await requestHandler(request, response, next)

        expect(response.redirect).toHaveBeenCalledWith(redirectUrl)
      },
    )

    it.each([
      ['existing', false, paths.applications.searchByCrn({})],
      ['new cohort', true, paths.applications.newCohorts.bail.searchByCrn({})],
    ])(
      'redirects to the %s searchCrn page when application origin is courtBail',
      async (_name: string, newCohorts: boolean, redirectUrl: string) => {
        request.body = {
          applicationOrigin: 'courtBail' as BailApplicationOrigin,
        }

        const requestHandler = applicationsController.selectBailApplicationOrigin({ newCohorts })
        await requestHandler(request, response, next)

        expect(response.redirect).toHaveBeenCalledWith(redirectUrl)
      },
    )

    it.each([
      ['existing', false, paths.applications.unauthorisedCourtBailApplication({})],
      ['new cohort', true, paths.applications.newCohorts.bail.unauthorisedCourtBailApplication({})],
    ])(
      'redirects to the %s unauthorised court bail page when the application origin is courtBail and the user does not have the CAS2_COURT_BAIL_REFERRER role',
      async (_name: string, newCohorts: boolean, redirectUrl: string) => {
        request.body = {
          applicationOrigin: 'courtBail' as BailApplicationOrigin,
        }

        response = createMock<Response>({
          locals: { user: { userRoles: ['CAS2_PRISON_BAIL_REFERRER'] } },
        })

        const requestHandler = applicationsController.selectBailApplicationOrigin({ newCohorts })
        await requestHandler(request, response, next)

        expect(response.redirect).toHaveBeenCalledWith(redirectUrl)
      },
    )

    it.each([
      ['existing', false, paths.applications.unauthorisedPrisonBailApplication({})],
      ['new cohort', true, paths.applications.newCohorts.bail.unauthorisedPrisonBailApplication({})],
    ])(
      'redirects to the %s unauthorised prison bail page when the application origin is prisonBail and the user does not have the CAS2_PRISON_BAIL_REFERRER role',
      async (_name: string, newCohorts: boolean, redirectUrl: string) => {
        request.body = {
          applicationOrigin: 'prisonBail' as BailApplicationOrigin,
        }

        response = createMock<Response>({
          locals: { user: { userRoles: ['CAS2_COURT_BAIL_REFERRER'] } },
        })

        const requestHandler = applicationsController.selectBailApplicationOrigin({ newCohorts })
        await requestHandler(request, response, next)

        expect(response.redirect).toHaveBeenCalledWith(redirectUrl)
      },
    )
  })

  describe('searchByPrisonNumber', () => {
    beforeEach(() => {
      ;(fetchErrorsAndUserInput as jest.Mock).mockImplementation(() => {
        return { errors: {}, errorSummary: [], userInput: {} }
      })
    })

    it('renders the enter prison number template for the existing prisonBail route', async () => {
      const requestHandler = applicationsController.searchByPrisonNumber()
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/search-by-prison-number', {
        errors: {},
        errorSummary: [],
        pageHeading: 'Enter the applicant’s prison number',
        backUrl: paths.applications.applicationOrigin({}),
        nextUrl: paths.applications.people.findByPrisonNumber({}),
      })
    })

    it('renders the enter prison number template for the new cohorts prisonBail route', async () => {
      const requestHandler = applicationsController.searchByPrisonNumber({ newCohorts: true })
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/search-by-prison-number', {
        errors: {},
        errorSummary: [],
        pageHeading: 'Enter the applicant’s prison number',
        backUrl: paths.applications.newCohorts.bail.applicationOrigin({}),
        nextUrl: paths.applications.newCohorts.bail.people.findByPrisonNumber({}),
      })
    })

    it('renders the form with errors and user input if an error has been sent to the flash', async () => {
      const errorsAndUserInput = createMock<ErrorsAndUserInput>()
      ;(fetchErrorsAndUserInput as jest.Mock).mockReturnValue(errorsAndUserInput)

      const requestHandler = applicationsController.searchByPrisonNumber()
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/search-by-prison-number', {
        pageHeading: 'Enter the applicant’s prison number',
        backUrl: paths.applications.applicationOrigin({}),
        nextUrl: paths.applications.people.findByPrisonNumber({}),
        errors: errorsAndUserInput.errors,
        errorSummary: errorsAndUserInput.errorSummary,
        errorStatusCode: errorsAndUserInput.errorStatusCode,
        ...errorsAndUserInput.userInput,
      })
    })
  })

  describe('searchByCrn', () => {
    beforeEach(() => {
      request = createMock<Request>({
        user: { token },
        query: {},
      })
      ;(fetchErrorsAndUserInput as jest.Mock).mockImplementation(() => {
        return { errors: {}, errorSummary: [], userInput: {} }
      })
    })

    it('renders the enter CRN template for the existing court bail route', async () => {
      const requestHandler = applicationsController.searchByCrn()
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/search-by-crn', {
        applicationOrigin: 'courtBail',
        errors: {},
        errorSummary: [],
        pageHeading: "Enter the person's CRN",
        backUrl: paths.applications.applicationOrigin({}),
        nextUrl: paths.applications.people.findByCrn({}),
      })
    })

    it('renders the enter CRN template for the existing prison bail route', async () => {
      request = createMock<Request>({
        user: { token },
        query: { usePrisonBailApplicationOrigin: 'true' },
      })

      const requestHandler = applicationsController.searchByCrn()
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/search-by-crn', {
        applicationOrigin: 'prisonBail',
        errors: {},
        errorSummary: [],
        pageHeading: "Enter the person's CRN",
        backUrl: paths.applications.applicationOrigin({}),
        nextUrl: paths.applications.people.findByCrn({}),
      })
    })

    it('renders the enter CRN template for the new cohorts bail route', async () => {
      const requestHandler = applicationsController.searchByCrn('bail')
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/search-by-crn', {
        applicationOrigin: 'courtBail',
        errors: {},
        errorSummary: [],
        pageHeading: "Enter the person's CRN",
        backUrl: paths.applications.newCohorts.bail.applicationOrigin({}),
        nextUrl: paths.applications.newCohorts.bail.people.findByCrn({}),
      })
    })

    it('renders the enter CRN template for the new cohorts other cohorts route', async () => {
      const requestHandler = applicationsController.searchByCrn('other')
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/search-by-crn', {
        applicationOrigin: 'other',
        errors: {},
        errorSummary: [],
        pageHeading: "Enter the person's CRN",
        backUrl: paths.applications.newCohorts.beforeYouStart({}),
        nextUrl: paths.applications.newCohorts.people.findByCrn({}),
      })
    })

    it('renders the form with errors and user input if an error has been sent to the flash', async () => {
      const errorsAndUserInput = createMock<ErrorsAndUserInput>()
      ;(fetchErrorsAndUserInput as jest.Mock).mockReturnValue(errorsAndUserInput)

      const requestHandler = applicationsController.searchByCrn()
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/search-by-crn', {
        applicationOrigin: 'courtBail',
        pageHeading: "Enter the person's CRN",
        backUrl: paths.applications.applicationOrigin({}),
        nextUrl: paths.applications.people.findByCrn({}),
        errors: errorsAndUserInput.errors,
        errorSummary: errorsAndUserInput.errorSummary,
        ...errorsAndUserInput.userInput,
      })
    })
  })

  describe('unauthorisedCourtBailApplication', () => {
    it.each([
      ['existing', undefined, paths.applications.applicationOrigin({})],
      ['new', 'bail', paths.applications.newCohorts.bail.applicationOrigin({})],
    ])(
      'renders the unauthorised court bail application template for the %s bail route',
      async (_name: string, newCohortOrigin: NewCohortApplicationOrigin | undefined, backUrl: string) => {
        ;(fetchErrorsAndUserInput as jest.Mock).mockImplementation(() => {
          return { errors: {}, errorSummary: [], userInput: {} }
        })

        const requestHandler = applicationsController.unauthorisedCourtBailApplication(newCohortOrigin)
        await requestHandler(request, response, next)

        expect(response.render).toHaveBeenCalledWith('applications/unauthorised-court-bail-application', {
          errors: {},
          errorSummary: [],
          pageHeading: 'You are unauthorised to make a court bail application',
          backUrl,
        })
      },
    )

    it('renders the form with errors and user input if an error has been sent to the flash', async () => {
      const errorsAndUserInput = createMock<ErrorsAndUserInput>()
      ;(fetchErrorsAndUserInput as jest.Mock).mockReturnValue(errorsAndUserInput)

      const requestHandler = applicationsController.unauthorisedCourtBailApplication()
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/unauthorised-court-bail-application', {
        pageHeading: 'You are unauthorised to make a court bail application',
        backUrl: paths.applications.applicationOrigin({}),
        errors: errorsAndUserInput.errors,
        errorSummary: errorsAndUserInput.errorSummary,
        ...errorsAndUserInput.userInput,
      })
    })
  })

  describe('unauthorisedPrisonBailApplication', () => {
    it.each([
      ['existing', undefined, paths.applications.applicationOrigin({})],
      ['new', 'bail', paths.applications.newCohorts.bail.applicationOrigin({})],
    ])(
      'renders the unauthorised prison bail application template for the %s bail route',
      async (_name: string, newCohortOrigin: NewCohortApplicationOrigin | undefined, backUrl: string) => {
        ;(fetchErrorsAndUserInput as jest.Mock).mockImplementation(() => {
          return { errors: {}, errorSummary: [], userInput: {} }
        })

        const requestHandler = applicationsController.unauthorisedPrisonBailApplication(newCohortOrigin)
        await requestHandler(request, response, next)

        expect(response.render).toHaveBeenCalledWith('applications/unauthorised-prison-bail-application', {
          errors: {},
          errorSummary: [],
          pageHeading: 'You are unauthorised to make a prison bail application',
          backUrl,
        })
      },
    )

    it('renders the form with errors and user input if an error has been sent to the flash', async () => {
      const errorsAndUserInput = createMock<ErrorsAndUserInput>()
      ;(fetchErrorsAndUserInput as jest.Mock).mockReturnValue(errorsAndUserInput)

      const requestHandler = applicationsController.unauthorisedPrisonBailApplication()
      await requestHandler(request, response, next)

      expect(response.render).toHaveBeenCalledWith('applications/unauthorised-prison-bail-application', {
        pageHeading: 'You are unauthorised to make a prison bail application',
        backUrl: paths.applications.applicationOrigin({}),
        errors: errorsAndUserInput.errors,
        errorSummary: errorsAndUserInput.errorSummary,
        ...errorsAndUserInput.userInput,
      })
    })
  })

  describe('submit', () => {
    beforeEach(() => {
      const mockTaskList = { status: 'complete', taskStatuses: {} }
      ;(TaskListService as jest.Mock).mockImplementation(() => mockTaskList)
    })

    it('renders the application submission confirmation page', async () => {
      const application = applicationFactory.build()

      ;(buildDocument as jest.Mock).mockReturnValue({})

      request.params.id = 'some-id'

      applicationService.findApplication.mockResolvedValue(application)

      const requestHandler = applicationsController.submit()
      await requestHandler(request, response, next)

      expect(applicationService.findApplication).toHaveBeenCalledWith(request.user.token, request.params.id)
      expect(applicationService.submit).toHaveBeenCalledWith(request.user.token, application)
      expect(response.render).toHaveBeenCalledWith('applications/confirm', {
        pageHeading: 'Application confirmation',
        application,
      })
    })

    describe('when an error occurs', () => {
      it('passes error to error handler', async () => {
        const err = new Error()
        applicationService.submit.mockImplementation(() => {
          throw err
        })

        const application = applicationFactory.build()

        ;(buildDocument as jest.Mock).mockReturnValue({})

        request.params.id = 'some-id'

        applicationService.findApplication.mockResolvedValue(application)

        const requestHandler = applicationsController.submit()
        await requestHandler(request, response, next)

        expect(catchValidationErrorOrPropogate).toHaveBeenCalledWith(
          request,
          response,
          err,
          paths.applications.show({ id: application.id }),
        )
      })
    })

    describe('when application is incomplete', () => {
      it('flashes errors and redirects to the application show page', () => {
        const application = applicationFactory.build()
        const mockTaskList: Partial<TaskListService> = {
          status: 'incomplete',
          taskStatuses: { task1: 'complete', task2: 'in_progress' },
          firstIncompleteTask: 'task2',
        }
        ;(TaskListService as jest.Mock).mockImplementation(() => mockTaskList)
        ;(errorMessage as jest.Mock).mockReturnValue({
          text: 'You must complete all tasks before submitting the application',
        })

        applicationsController.handleIncompleteTasks(request, response, application, mockTaskList as TaskListService)

        expect(request.flash).toHaveBeenCalledWith('errors', {
          taskList: { text: 'You must complete all tasks before submitting the application' },
        })
        expect(request.flash).toHaveBeenCalledWith('errorSummary', [
          {
            text: 'You must complete all tasks before submitting the application',
            href: '#task2-status',
          },
        ])
        expect(response.redirect).toHaveBeenCalledWith(paths.applications.show({ id: application.id }))
      })
    })
  })

  describe('appendToList', () => {
    const page = createMock<TaskListPage>({})

    beforeEach(() => {
      request.body = {
        exampleField: 'example answer',
      }
      request.query = {}
      request.params = {
        id: faker.string.uuid(),
        page: 'example-page',
        task: 'example-task',
      }
      request.flash = jest.fn()

      const PageConstructor = jest.fn()
      ;(getPage as jest.Mock).mockReturnValue(PageConstructor)

      applicationService.initializePage.mockResolvedValue(page)
    })

    describe('when there is a redirect path', () => {
      it('redirects to that path', async () => {
        request.query = {
          redirectPage: 'redirect-page',
        }

        applicationService.appendToList.mockResolvedValue()
        ;(generateSuccessMessage as jest.Mock).mockReturnValue('')

        const requestHandler = applicationsController.appendToList()

        await requestHandler({ ...request }, response)

        expect(applicationService.appendToList).toHaveBeenCalledWith(page, request)

        expect(request.flash).toHaveBeenCalledWith('success', '')

        expect(response.redirect).toHaveBeenCalledWith(
          `/applications/${request.params.id}/tasks/example-task/pages/redirect-page`,
        )
      })
    })

    describe('when the page has a next page', () => {
      it('saves data and calls next function', async () => {
        page.next.mockReturnValue('next-page')

        applicationService.appendToList.mockResolvedValue()

        const requestHandler = applicationsController.appendToList()

        await requestHandler({ ...request }, response)

        expect(applicationService.appendToList).toHaveBeenCalledWith(page, request)

        expect(response.redirect).toHaveBeenCalledWith(
          paths.applications.pages.show({ id: request.params.id, task: 'example-task', page: 'next-page' }),
        )
      })
    })

    describe('when the page does not have a next page', () => {
      it('redirects to the task list page', async () => {
        page.next.mockReturnValue('')

        applicationService.appendToList.mockResolvedValue()

        const requestHandler = applicationsController.appendToList()

        await requestHandler({ ...request }, response)

        expect(applicationService.appendToList).toHaveBeenCalledWith(page, request)

        expect(response.redirect).toHaveBeenCalledWith(paths.applications.show({ id: request.params.id }))
      })
    })

    describe('when there are errors', () => {
      it('passes error to error handler', async () => {
        const err = new Error()
        applicationService.appendToList.mockImplementation(() => {
          throw err
        })

        const requestHandler = applicationsController.appendToList()

        await requestHandler({ ...request }, response)

        expect(catchValidationErrorOrPropogate).toHaveBeenCalledWith(
          request,
          response,
          err,
          paths.applications.pages.show({ id: request.params.id, task: 'example-task', page: 'example-page' }),
        )
      })
    })
  })

  describe('removeFromList', () => {
    const page = createMock<TaskListPage>({})

    beforeEach(() => {
      request.query = {
        redirectPage: 'return-page',
      }
      request.params = {
        id: faker.string.uuid(),
        task: 'example-task',
        page: 'example-page',
        index: '0',
      }

      const PageConstructor = jest.fn()
      ;(getPage as jest.Mock).mockReturnValue(PageConstructor)

      applicationService.initializePage.mockResolvedValue(page)
    })

    describe('when item is successfully removed', () => {
      it('renders the page', async () => {
        applicationService.removeFromList.mockResolvedValue()

        const requestHandler = applicationsController.removeFromList()

        await requestHandler({ ...request }, response)

        expect(applicationService.removeFromList).toHaveBeenCalledWith(request)

        expect(response.redirect).toHaveBeenCalledWith(
          paths.applications.pages.show({ id: request.params.id, task: 'example-task', page: 'return-page' }),
        )
      })
    })

    describe('when an error occurs', () => {
      it('passes error to error handler', async () => {
        const err = new Error()
        applicationService.removeFromList.mockImplementation(() => {
          throw err
        })

        const requestHandler = applicationsController.removeFromList()

        await requestHandler({ ...request }, response)

        expect(catchValidationErrorOrPropogate).toHaveBeenCalledWith(
          request,
          response,
          err,
          paths.applications.pages.show({ id: request.params.id, task: 'example-task', page: 'return-page' }),
        )
      })
    })
  })

  describe('update', () => {
    const page = createMock<TaskListPage>({})

    const taskData = `{
    "example-task": {
      "example-page": {
        "exmaplePageQuestion": "example text"
      }
    }
  }`

    beforeEach(() => {
      request.body = {
        taskData,
        pageName: 'example-page',
        taskName: 'example-task',
      }

      request.params = {
        id: faker.string.uuid(),
      }

      const PageConstructor = jest.fn()
      ;(getPage as jest.Mock).mockReturnValue(PageConstructor)

      applicationService.initializePage.mockResolvedValue(page)
    })

    describe('when the page has a next page', () => {
      it('saves data and calls next function', async () => {
        page.next.mockReturnValue('next-page')

        applicationService.saveData.mockResolvedValue()

        const requestHandler = applicationsController.update()

        await requestHandler({ ...request }, response, next)

        expect(applicationService.saveData).toHaveBeenCalledWith(JSON.parse(taskData), request)

        expect(response.redirect).toHaveBeenCalledWith(
          paths.applications.pages.show({ id: request.params.id, task: 'example-task', page: 'next-page' }),
        )
      })
    })
    describe('when the page does not have a next page', () => {
      it('redirects to the task list page', async () => {
        page.next.mockReturnValue('')

        applicationService.saveData.mockResolvedValue()

        const requestHandler = applicationsController.update()

        await requestHandler({ ...request }, response, next)

        expect(applicationService.saveData).toHaveBeenCalledWith(JSON.parse(taskData), request)

        expect(response.redirect).toHaveBeenCalledWith(paths.applications.show({ id: request.params.id }))
      })
    })

    describe('when there are errors', () => {
      it('passes error to error handler', async () => {
        const err = new Error()
        applicationService.saveData.mockImplementation(() => {
          throw err
        })

        const requestHandler = applicationsController.update()

        await requestHandler({ ...request }, response, next)

        expect(catchValidationErrorOrPropogate).toHaveBeenCalledWith(
          request,
          response,
          err,
          paths.applications.pages.show({ id: request.params.id, task: 'example-task', page: 'example-page' }),
        )
      })
    })
  })

  describe('addNote', () => {
    describe('when a note is added', () => {
      it('redirects to the overview page with a success message', async () => {
        request.params = {
          id: faker.string.uuid(),
        }

        request.query = {
          applicationId: 'application-id',
        }

        request.body = { note: 'some notes' }

        const note = applicationNoteFactory.build()

        submittedApplicationService.addApplicationNote.mockImplementation(async () => note)

        const requestHandler = applicationsController.addNote()
        await requestHandler(request, response)

        expect(request.flash).toHaveBeenCalledWith('success', 'Your note was saved.')
        expect(response.redirect).toHaveBeenCalledWith(paths.applications.overview({ id: 'application-id' }))
      })
    })

    describe('when there is an error that is not a 400', () => {
      it('passes the error to the error handler', async () => {
        request.params = {
          id: faker.string.uuid(),
        }

        request.query = {
          applicationId: 'application-id',
        }

        request.body = { note: 'some notes' }

        const err = new Error()
        submittedApplicationService.addApplicationNote.mockImplementation(() => {
          throw err
        })

        const requestHandler = applicationsController.addNote()
        await requestHandler(request, response)
        expect(catchValidationErrorOrPropogate).toHaveBeenCalledWith(
          request,
          response,
          err,
          paths.applications.overview({ id: 'application-id' }),
        )
      })
    })

    describe('when there is a 400 error', () => {
      it('adds the error to the flash and redirects back to the page', async () => {
        request.params = {
          id: faker.string.uuid(),
        }

        request.query = {
          applicationId: 'application-id',
        }

        request.body = { note: 'some notes' }

        const err = { data: {}, status: 400 }

        submittedApplicationService.addApplicationNote.mockImplementation(() => {
          throw err
        })

        const requestHandler = applicationsController.addNote()
        await requestHandler(request, response)
        expect(request.flash).toHaveBeenCalledWith('errors', {
          note: { text: 'Enter a note for the assessor' },
        })
        expect(response.redirect).toHaveBeenCalledWith(paths.applications.overview({ id: 'application-id' }))
      })
    })
  })

  describe('confirmSubmission', () => {
    it('renders the confirm submission template', async () => {
      const id = faker.string.uuid()
      request.params = {
        id,
      }

      const requestHandler = applicationsController.confirmSubmission()

      await requestHandler(request, response)

      expect(response.render).toHaveBeenCalledWith('applications/confirm-submission', {
        pageHeading: 'Confirm application submission',
        applicationId: id,
      })
    })
  })
})

import 'cypress-axe'
import { Result } from 'axe-core'
import {
  Cas2Application as Application,
  Cas2ApplicationSummaryDto,
  FullPerson,
  Cas2SubmittedApplication as SubmittedApplication,
} from '@approved-premises/api'
import { SummaryListItem } from '@approved-premises/ui'
import errorLookups from '../../server/i18n/en/errors.json'
import { DateFormats } from '../../server/utils/dateUtils'
import { applicationTypeLabel } from '../../server/utils/applications/cohortLabels'
import paths from '../../server/paths/apply'

export type PageElement = Cypress.Chainable<JQuery>

export default abstract class Page {
  static verifyOnPage<T>(constructor: new (...args: Array<unknown>) => T, ...args: Array<unknown>): T {
    return new constructor(...args)
  }

  protected constructor(
    private readonly title: string,
    private readonly name?: string,
  ) {
    this.checkOnPage()

    if (name) {
      this.checkNameIsNotInDocumentTitle()
    }
  }

  checkOnPage(): void {
    cy.get('h1').contains(this.title)
    cy.injectAxe()
    cy.configureAxe({
      rules: [
        // Temporary rule whilst this issue is resolved https://github.com/w3c/aria/issues/1404
        { id: 'aria-allowed-attr', reviewOnFail: true },
        // Ignore the "All page content should be contained by landmarks", which conflicts with GOV.UK guidance (https://design-system.service.gov.uk/components/back-link/#how-it-works)
        { id: 'region', reviewOnFail: true, selector: '.govuk-back-link' },
      ],
    })
    cy.checkA11y(undefined, undefined, this.logAccessibilityViolations)
  }

  checkNameIsNotInDocumentTitle(): void {
    cy.title().should('not.include', this.name)
  }

  clickSubmit(text = 'Save and continue'): void {
    cy.get('button').contains(text).click()
  }

  clickContinue(): void {
    cy.get('button').contains('Continue').click()
  }

  checkRadioByNameAndValue(name: string, option: string): void {
    cy.get(`input[name="${name}"][value="${option}"]`).check()
  }

  checkRadioByNameAndLabel(name: string, label: string): void {
    cy.get(`input[name="${name}"]`).siblings('label').contains(label).siblings('input').check()
  }

  checkCheckboxByValue(option: string): void {
    cy.get(`input[value="${option}"]`).check()
  }

  getTextInputByIdAndEnterDetails(id: string, details: string): void {
    cy.get(`#${id}`).type(details)
  }

  getTextInputByLabelAndEnterDetails(label: string, details: string): void {
    cy.get('label')
      .contains(label)
      .closest('.govuk-form-group')
      .within(() => {
        cy.get('input').clear()
        cy.get('input').type(details)
      })
  }

  shouldShowErrorMessagesForFields(fields: Array<string>, error?: string): void {
    fields.forEach(field => {
      const errorMessagesLookup = error || errorLookups[error || field].empty

      cy.get('.govuk-error-summary').should('contain', errorMessagesLookup)
      cy.get(`[data-cy-error-${field}]`).should('contain', errorMessagesLookup)
    })
  }

  clickBack(): void {
    cy.get('a').contains('Back').click()
  }

  signOut = (): PageElement => cy.get('[data-qa=signOut]')

  manageDetails = (): PageElement => cy.get('[data-qa=manageDetails]')

  logAccessibilityViolations(violations: Result[]): void {
    cy.task('logAccessibilityViolationsSummary', `Accessibility violations detected: ${violations.length}`)

    const violationData = violations.map(({ id, impact, description, nodes }) => ({
      id,
      impact,
      description,
      nodes: nodes.length,
      nodeTargets: nodes.map(node => node.target).join(' - '),
    }))

    cy.task('logAccessibilityViolationsTable', violationData)
  }

  clickLink(label: string): void {
    cy.get('a:visible').contains(label).click()
  }

  clickRemove(): void {
    cy.get('a').contains('Remove').click()
  }

  getSelectInputByIdAndSelectAnEntry(id: string, entry: string): void {
    cy.get(`#${id}`).select(entry)
  }

  completeDateInputs(prefix: string, date: string): void {
    const parsedDate = DateFormats.isoToDateObj(date)
    cy.get(`#${prefix}-day`).type(parsedDate.getDate().toString())
    cy.get(`#${prefix}-month`).type(`${parsedDate.getMonth() + 1}`)
    cy.get(`#${prefix}-year`).type(parsedDate.getFullYear().toString())
  }

  checkTermAndDescription(term: string, description: string): void {
    const formattedDescription = this.removeWhiteSpaceAndLineBreaks(description)
    const formattedTerm = this.removeHtmlBreaks(term)

    cy.get('dt')
      .contains(formattedTerm)
      .parents('.govuk-summary-list__row')
      .within(() => {
        cy.get('dd').invoke('text').should('contain', formattedDescription)
      })
  }

  checkTermAndDescriptionForAnswers(term: string, description: string, testId: string): void {
    const formattedDescription = this.removeWhiteSpaceAndLineBreaks(description)
    const formattedTerm = this.removeHtmlBreaks(term)

    cy.get(`[data-testid=${testId}]`)
      .parents('.govuk-summary-list__row')
      .within(() => {
        cy.get('dt').contains(formattedTerm)
        cy.get('dd').invoke('text').should('contain', formattedDescription)
      })
  }

  removeWhiteSpaceAndLineBreaks(stringToReplace: string = ''): string {
    return stringToReplace.trim().replace(/(\r\n|\n|\r)/gm, '')
  }

  removeHtmlBreaks(stringToReplace: string): string {
    return stringToReplace.replace(/<br \/>/g, '')
  }

  hasApplicantDetails(application: SubmittedApplication | Application): void {
    const person = application.person as FullPerson
    cy.get(`[data-cy-check-your-answers-section="applicant-details"]`).within(() => {
      this.checkTermAndDescription('Application type', applicationTypeLabel(application))
      this.checkTermAndDescription('Full name', person.name)
      this.checkTermAndDescription(
        'Date of birth',
        DateFormats.isoDateToUIDate(person.dateOfBirth, { format: 'short' }),
      )
      this.checkTermAndDescription('Nationality', person.nationality)
      this.checkTermAndDescription('Sex', person.sex)
      this.checkTermAndDescription('Prison number', person.nomsNumber)
      cy.get('dt')
        .contains(/Prison $/)
        .parent()
        .within(() => {
          cy.get('dd').invoke('text').should('contain', person.prisonName)
        })
      this.checkTermAndDescription('PNC number', person.pncNumber)
      this.checkTermAndDescription('CRN from NDelius', person.crn)
    })
  }

  shouldShowApplications(applications: Array<Cas2ApplicationSummaryDto>, inProgress = false): void {
    applications.forEach(application => {
      this.getApplicationRow(application).within(() => {
        this.shouldShowApplicationName(application, inProgress)
      })
    })
  }

  protected getApplicationRow(application: Cas2ApplicationSummaryDto): PageElement {
    return application.personSummary.personType === 'Found'
      ? cy.get(`a[data-cy-id="${application.id}"]`).closest('tr')
      : cy.contains('tr', application.crn)
  }

  protected shouldShowApplicationName(application: Cas2ApplicationSummaryDto, inProgress = false): void {
    const { personSummary } = application
    cy.get('th')
      .first()
      .within(() => {
        if (personSummary.personType === 'Found') {
          expect(personSummary).to.have.property('name')
          if ('name' in personSummary) {
            cy.get('a')
              .should('contain.text', personSummary.name)
              .and(
                'have.attr',
                'href',
                inProgress
                  ? paths.applications.show({ id: application.id })
                  : paths.applications.overview({ id: application.id }),
              )
          }
        } else {
          cy.root().should(
            'contain.text',
            personSummary.personType === 'LimitedAccess' ? `LAO: ${personSummary.crn}` : 'Not Found',
          )
          cy.get('a').should('not.exist')
        }
      })
  }

  shouldShowErrorSummary(text: string): void {
    cy.get('.govuk-error-summary').should('contain', text)
  }

  shouldNotShowErrorSummary(text: string): void {
    cy.get('.govuk-error-summary').should('not.contain', text)
  }

  parseHtml(actual: JQuery<HTMLElement>, expected: string) {
    // Normalise whitespace in both the actual and expected text,
    // so we don't have to worry about small differences in whitespace
    const normaliseWhitespace = (input: string): string => input.trim().replace(/\s+/g, ' ')

    const parser = new DOMParser()
    const doc = parser.parseFromString(expected, 'text/html')

    return { actual: normaliseWhitespace(actual.text()), expected: normaliseWhitespace(doc.body.innerText) }
  }

  assertDefinition(term: string, value: string, valueType: 'text' | 'html' = 'text'): void {
    cy.get('dt').contains(term).parents('.govuk-summary-list__row').find('> dd.govuk-summary-list__value').as('dd')
    if (value) {
      if (valueType === 'html') {
        cy.get('@dd').then($dd => {
          const { actual, expected } = this.parseHtml($dd, value)
          expect(actual).to.equal(expected)
        })
      } else {
        cy.get('@dd').should(`contain.text`, value.trim())
      }
    } else {
      cy.get('@dd').invoke('text').should('match', /^\s*$/)
    }
  }

  shouldContainSummaryListItems(items: Array<SummaryListItem>): void {
    items.forEach(item => {
      let key: string
      if ('text' in item.key) {
        key = item.key.text
      } else {
        const parser = new DOMParser()
        key = parser.parseFromString(item.key.html, 'text/html').body.textContent
      }
      const value = 'text' in item.value ? item.value.text : item.value.html

      this.assertDefinition(key, value, 'text' in item.value ? 'text' : 'html')
    })
  }

  shouldShowTextArea(name: string, text: string): void {
    cy.get(`textArea[name=${name}]`).should('have.value', text)
  }
}

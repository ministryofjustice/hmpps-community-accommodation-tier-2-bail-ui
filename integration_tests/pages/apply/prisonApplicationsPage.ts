import { Cas2ApplicationSummaryDto } from '@approved-premises/api'
import paths from '../../../server/paths/apply'
import Page from '../page'
import { cohortLabel } from '../../../server/utils/applications/cohortLabels'

export default class PrisonApplicationsPage extends Page {
  constructor() {
    const name = undefined
    super('All CAS2 prison bail applications', name)
  }

  static visit(): PrisonApplicationsPage {
    cy.visit(paths.applications.prison({}))

    return new PrisonApplicationsPage()
  }

  shouldShowApplications(applications: Array<Cas2ApplicationSummaryDto>): void {
    applications.forEach(application => {
      this.getApplicationRow(application).within(() => {
        this.shouldShowApplicationName(application)
        cy.get('td').eq(0).contains(application.nomsNumber)
        cy.get('td').eq(2).contains(application.crn)
        cy.get('td').eq(4).contains(cohortLabel(application.cohort))
        cy.get('td').eq(5).contains(application.latestStatusUpdate.label)
      })
    })
  }
}

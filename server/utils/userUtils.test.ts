import { sectionsForUser, sections } from './userUtils'
import config from '../config'

jest.mock('../config')

describe('userUtils', () => {
  afterEach(() => {
    config.flags.cas2IsrEnabled = false
  })

  describe('sectionsForUser', () => {
    it('should return an empty array for a user with no roles', () => {
      expect(sectionsForUser([])).toEqual([])
    })

    it('should return correct sections for an admin', () => {
      const expected = [sections.submittedApplications]
      expect(sectionsForUser(['CAS2_ADMIN'])).toEqual(expected)
    })

    it('should return correct sections for an assessor', () => {
      const expected = [sections.viewAllReferrals]
      expect(sectionsForUser(['CAS2_ASSESSOR'])).toEqual(expected)
    })

    it('should return correct sections for a management information user', () => {
      const expected = [sections.managementInformationReports]
      expect(sectionsForUser(['CAS2_MI'])).toEqual(expected)
    })

    it('should not return section for prison dashboard for CAS2 court bail referrer', () => {
      const expected = [sections.applications, sections.newApplication]
      expect(sectionsForUser(['CAS2_COURT_BAIL_REFERRER'])).toEqual(expected)
    })

    it('should return section for prison dashboard for CAS2 prison bail referrer', () => {
      const expected = [sections.applications, sections.newApplication, sections.prisonApplications]
      expect(sectionsForUser(['CAS2_PRISON_BAIL_REFERRER'])).toEqual(expected)
    })

    it('should return section for prison dashboard for CAS2 prison bail referrer with the new cohorts route when ISR feature flag is enabled', () => {
      config.flags.cas2IsrEnabled = true
      const expected = [sections.applications, sections.newApplicationNewCohorts, sections.prisonApplications]
      expect(sectionsForUser(['CAS2_PRISON_BAIL_REFERRER'])).toEqual(expected)
    })
  })
})

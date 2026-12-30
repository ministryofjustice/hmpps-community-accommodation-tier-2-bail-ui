/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ApplicationOrigin } from './ApplicationOrigin';
import type { Cas2EligibilityOverrideDto } from './Cas2EligibilityOverrideDto';
export type SubmitCas2Application = {
    accommodationStartDate?: string;
    /**
     * Id of the application being submitted
     */
    applicationId: string;
    applicationOrigin: ApplicationOrigin;
    bailHearingDate?: string;
    conditionalReleaseDate?: string;
    eligibilityOverride?: Cas2EligibilityOverrideDto;
    hdcEligibilityDate?: string;
    /**
     * First and second preferences for where the accommodation should be located, pipe-separated
     */
    preferredAreas?: string;
    telephoneNumber: string;
    translatedDocument: any;
};


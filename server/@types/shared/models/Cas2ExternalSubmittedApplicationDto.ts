/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { Cas2MarkedAsArrived } from './Cas2MarkedAsArrived';
export type Cas2ExternalSubmittedApplicationDto = {
    cancelledReason?: string;
    latestAssessmentStatus?: string;
    /**
     * We're removing arrival functionality in CAS2
     * @deprecated
     */
    markedAsArrived?: Cas2MarkedAsArrived;
    offerDeclinedReason?: string;
    submittedAt: string;
};


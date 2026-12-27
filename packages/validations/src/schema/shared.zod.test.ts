import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dateOfBirthSchema, isValidCalendarIsoDate } from './shared.zod';
import { updateProfileSchema } from './profiel.zod';

void describe('dateOfBirthSchema strikte kalenderdatum-validatie', () => {
    void it('accepteert geldige kalenderdatums inclusief schrikkeldag', () => {
        assert.equal(isValidCalendarIsoDate('2000-02-29'), true);
        assert.equal(isValidCalendarIsoDate('2001-06-15'), true);
        assert.equal(dateOfBirthSchema.safeParse('2000-02-29').success, true);
        assert.equal(dateOfBirthSchema.safeParse('2001-06-15').success, true);
    });

    void it('weigert niet-bestaande kalenderdatums zoals 29 feb in niet-schrikkeljaar en 30 feb', () => {
        assert.equal(isValidCalendarIsoDate('2001-02-29'), false);
        assert.equal(isValidCalendarIsoDate('2024-02-30'), false);
        assert.equal(isValidCalendarIsoDate('2024-04-31'), false);
        assert.equal(dateOfBirthSchema.safeParse('2001-02-29').success, false);
        assert.equal(dateOfBirthSchema.safeParse('2024-02-30').success, false);
        assert.equal(dateOfBirthSchema.safeParse('2024-04-31').success, false);
    });

    void it('weigert toekomstige datums, datums ouder dan 100 jaar en lege waarden in updateProfileSchema', () => {
        assert.equal(dateOfBirthSchema.safeParse('2999-01-01').success, false);
        assert.equal(dateOfBirthSchema.safeParse('1900-01-01').success, false);
        assert.equal(updateProfileSchema.safeParse({ date_of_birth: '2001-06-15' }).success, true);
        assert.equal(updateProfileSchema.safeParse({ date_of_birth: '' }).success, false);
        assert.equal(updateProfileSchema.safeParse({ date_of_birth: null }).success, false);
    });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import './zod-nl';
import { z } from 'zod';

void describe('zod-nl centrale Nederlandse locale', () => {
    void it('geeft Nederlandse foutmeldingen voor kale Zod-constraints via losse import { z } from "zod"', () => {
        const minResult = z.string().min(3).safeParse('a');
        assert.equal(minResult.success, false);
        assert.match(minResult.error.issues[0]?.message ?? '', /Te kort|verwacht/i);

        const emailResult = z.email().safeParse('geen-email');
        assert.equal(emailResult.success, false);
        assert.match(emailResult.error.issues[0]?.message ?? '', /Ongeldig.*emailadres/i);

        const numberResult = z.number().safeParse('niet-een-getal');
        assert.equal(numberResult.success, false);
        assert.match(numberResult.error.issues[0]?.message ?? '', /Ongeldige invoer.*verwacht getal/i);

        const uuidResult = z.uuid().safeParse('geen-uuid');
        assert.equal(uuidResult.success, false);
        assert.match(uuidResult.error.issues[0]?.message ?? '', /Ongeldig.*UUID/i);
    });
});

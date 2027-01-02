/*
 * Copyright (c) 2018 Abex
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *    list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
 * ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
 * (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
 * LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
 * ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
 * SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
/** Work for the client thread; returning false runs it again on the next client tick. */
export type ClientTask = () => boolean | void;

/**
 * RuneLite's ClientThread. JavaScript has one thread, so `invoke` always runs at once, as it does
 * for RuneLite code already on the client thread; the queues keep RuneLite's timing.
 */
export class ClientThread {
    private readonly invokes: ClientTask[] = [];
    private readonly invokesAtTickEnd: ClientTask[] = [];

    /** Runs now. A task that returns false is tried again every client tick until it doesn't. */
    invoke(task: ClientTask): void {
        if (task() === false) this.invokes.push(task);
    }

    /** Runs at the start of the next client tick, before ClientTick is posted. */
    invokeLater(task: ClientTask): void {
        this.invokes.push(task);
    }

    /** Runs once at the end of this client tick, before PostClientTick is posted. */
    invokeAtTickEnd(task: () => void): void {
        this.invokesAtTickEnd.push(() => {
            task();
        });
    }

    /** The client calls this at the start of every client tick. */
    runInvokes(): void {
        run(this.invokes);
    }

    /** The client calls this at the end of every client tick. */
    runInvokesAtTickEnd(): void {
        run(this.invokesAtTickEnd);
    }
}

/**
 * One pass over a queue. A task added while an earlier one runs joins this pass; one added by the
 * last task waits for the next, which is how RuneLite's queue iterates. One that throws is dropped.
 */
function run(queue: ClientTask[]): void {
    let index = 0;
    let more = queue.length > 0;
    while (more) {
        const task = queue[index];
        more = index + 1 < queue.length;
        let done = true;
        try {
            done = task() !== false;
        } catch (error) {
            console.error("[ClientThread] task failed", error);
        }
        if (done) queue.splice(index, 1);
        else index++;
    }
}

// macOS process counters for the benchmark only. The runner has already
// selected the app and its children, excluding the terminal workload.
#include <libproc.h>
#include <limits.h>
#include <mach/mach_time.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/resource.h>

int main(int argc, char **argv) {
    mach_timebase_info_data_t timebase;
    if (argc < 2 || mach_timebase_info(&timebase) != KERN_SUCCESS || timebase.denom == 0)
        return 1;
    for (int i = 1; i < argc; ++i) {
        char *end;
        long pid = strtol(argv[i], &end, 10);
        if (*end != '\0' || pid <= 1 || pid > INT_MAX)
            return 1;
        struct rusage_info_v4 usage = {0};
        if (proc_pid_rusage((int)pid, RUSAGE_INFO_V4, (rusage_info_t *)&usage) != 0) {
            perror("proc_pid_rusage");
            return 1;
        }
        // The CPU counters are Mach ticks. Convert to ns before crossing the pipe.
        double ns = (double)(usage.ri_user_time + usage.ri_system_time)
                    * timebase.numer / timebase.denom;
        printf("%ld %llu %.0f %llu %llu %llu %llu %llu\n", pid, usage.ri_proc_start_abstime, ns,
               usage.ri_resident_size, usage.ri_phys_footprint, usage.ri_lifetime_max_phys_footprint,
               usage.ri_instructions, usage.ri_cycles);
    }
    return 0;
}

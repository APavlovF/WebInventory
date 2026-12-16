using Microsoft.EntityFrameworkCore;
using WebInventory.Data;
using WebInventory.Visitors.Models;

namespace WebInventory.Visitors.Services;

public class VisitorsService(EfDbContext context)
{
    static readonly DateTime NoDate = DateTime.SpecifyKind(default, DateTimeKind.Utc);

    public static DateTime AsUtc(DateTime d) => d.Kind switch
    {
        DateTimeKind.Utc => d,
        DateTimeKind.Local => d.ToUniversalTime(),   // model binding of "...Z" query values lands here
        _ => DateTime.SpecifyKind(d, DateTimeKind.Utc) // no zone given: by contract it is UTC
    };

    public async Task<List<Visitor>> GetVisitors(DateTime? from, DateTime? to, int userId)
    {
        DateTime start = from.HasValue ? AsUtc(from.Value) : NoDate;
        DateTime end = to.HasValue ? AsUtc(to.Value) : DateTime.SpecifyKind(DateTime.MaxValue, DateTimeKind.Utc);

        List<Visitor> visitors = await context.Visitors.Where(v => v.UserId == userId)
            .Where(v => v.DateIn >= start && v.DateIn <= end).ToListAsync();

        return visitors;
    }
}
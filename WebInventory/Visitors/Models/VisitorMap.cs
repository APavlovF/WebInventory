using WebInventory.Models;

namespace WebInventory.Visitors.Models;

public class VisitorMap
{
    public static readonly List<ColumnDefinition<Visitor>> Columns =
    [
        new("Date in", x => x.DateIn),
        new("Date out", x => x.DateOut),
        new("Name", x => x.Name),
        new("Id", x => x.Badge),
        new("Role/Rank", x => x.Role),
        new("Destination", x => x.Destination),
        new("Note", x => x.Note),
    ];
}
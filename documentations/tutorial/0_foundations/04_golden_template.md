---
title: 黄金模板：点灯只占二十四行，剩下的全是骨架
---

# 黄金模板：点灯只占二十四行，剩下的全是骨架

上一章收工的时候咱们说好了，这一章咱们就把黄金模板跑起来。C 语言那一章备下的五样工具，咱们在上一章结尾已经数齐。这一章当场领任务的是三样，位操作、结构体指针、函数指针咱们马上就能在模板里见到，定宽类型与 volatile 的用场留在后面的章节里。环境篇已经把操作都教过了，怎么装工具链、怎么敲命令、烧不进去怎么排查，那边讲得比咱们细。这一章咱们换个问法，工程里的每个文件是什么、为什么这么摆，以后咱们开新工程时又该动哪里。咱们的解剖对象就是仓库里的 [project/0_template](https://github.com/Awesome-Embedded-Learning-Studio/ST-Forge/tree/main/project/0_template)，全课程的示例都从它复制起步，咱们把它逐个文件认清。

凡是能在开发电脑上跑的，咱们全部真跑、贴的都是真输出：从零的配置与编译、自检脚本、固件尺寸表，再到反汇编和 GDB 的离线查符号。烧录和板上现象本机跑不了，笔者的机器上此刻没挂 ST-Link，所以凡是写到板子上的预期现象，咱们都明说这是预期，验证得等咱们把板子接起来亲手做，咱们不冒充它已经跑过。

## 把家底摊开：哪些文件归咱们动，哪些是地基

咱们把模板的目录原样摊开，认一认里面的每个文件：

| 文件 | 干什么 |
| --- | --- |
| main.c | 应用入口，PC13 闪烁，复制后主要动笔的地方 |
| firmware/system.c | 时钟配置（HSI/2 × PLL16 = 64 MHz）与 SysTick |
| firmware/stm32f1xx_hal_conf.h | HAL 模块开关 |
| firmware/STM32F103C8TX_FLASH.ld | 链接脚本，Flash/SRAM 地址与段布局 |
| tools/check.sh | 自检，工具链、依赖、从零编译 |
| chmod_usb.sh | WSL 路线放 ST-Link 权限用 |
| CMakeLists.txt | 构建配置，HAL 源从 ../../third_party/STM32CubeF1 取 |
| .vscode/launch.json | Cortex-Debug 调试配置 |
| README.md | 模板的使用说明与复制约定 |

还有两个目录咱们没列进表：`build/` 和 `.cache/` 是自动生出来的，前者装的是编译产物、后者是编辑器的缓存，咱们复制新工程的时候都不带它们。

咱们把家底大致分一分。`main.c` 是咱们动笔写的应用代码，咱们满打满算数一遍，得到的是二十四行，用 `wc -l` 数出来的也是它。编辑器里显示的行数却是二十五，那是末行没带换行符的缘故，咱们按 wc 的口径数。`firmware/` 里的三样是公共底座，时钟、内存地图、HAL 开关都在这，咱们复制一百个工程也基本不动它们。剩下的 CMakeLists、check.sh、launch.json 是外围帮手，分别管了构建、自检、调试。chmod_usb.sh 和 README.md 也算外围的零碎：一个是 WSL 路线放权限的小工具，一个是模板自带的说明书。这里有个容易看漏的事实：HAL 库源码根本不在模板里，它住在仓库级的 `third_party/STM32CubeF1`（git 子模块），所以拿到仓库的第一件事是 `git submodule update --init`，少了它 CMake 会直接报找不到 `system_stm32f1xx.c`。

咱们就从 CMakeLists 开始，一份一份地看过去。

## CMakeLists.txt：构建、链接、烧录的指令全在这个文件里

CMakeLists 是整个工程的中枢。咱们从头往下读，它一共管了四摊事。

开头一段是交叉编译的身份声明。咱们把 `CMAKE_SYSTEM_NAME` 设成 Generic、`CMAKE_SYSTEM_PROCESSOR` 设成 ARM，再把 C 和汇编的编译器都指到 `arm-none-eabi-gcc`，这是在告诉 CMake：咱们编的东西没有操作系统，目标也不是开发用的电脑。它的旁边还留着一行 `CMAKE_TRY_COMPILE_TARGET_TYPE STATIC_LIBRARY`，管的是 CMake 的试探动作。CMake 在配置的时候会拿一个小程序的编译来验证编译器好不好用，可交叉编译出的程序没法在开发电脑上运行，有了这一行，它就只编成静态库、不试跑了。

咱们再往下看编译选项。`-mcpu=cortex-m3 -mthumb` 上一章咱们就见过这对搭档，目标内核与指令集就是这么定下来的。咱们再认 `-DUSE_HAL_DRIVER -DSTM32F103xB` 两个宏，前者告诉 HAL 头文件按应用工程的方式用，后者声明的是 F103 小容量款。HAL 里一堆按型号分支的代码，选边靠的就是它。`-O2` 定的是优化级别，`-Wall -Wextra` 把两组常用的警告打开，环境篇调试篇提过的 `-O0 -g3` 是调试时的临时构型，正式编译走的就是这里的 `-O2`。`-ffunction-sections -fdata-sections` 为的是让每个函数、每个数据各占一段，这是给后面的清理工做的准备，咱们到讲编译链路的时候看效果。`-Wno-missing-field-initializers` 压掉的则是“结构体少初始化几个字段”的一类提醒。这个选项笔者实测过：把它删掉再全量编译，数下来的警告还是原来的四条 unused parameter，一条也没添新的，HAL 里的 `= {0}` 写法编译器本来就豁免。咱们留着它算个保险，防自己哪天写出部分初始化的结构体。

源文件的来路分成明写和收编两部分。`add_executable` 明写四样：咱们自己的 `main.c` 和 `firmware/system.c`，加上从子模块取来的 `system_stm32f1xx.c` 和启动文件 `startup_stm32f103xb.s`。注意启动文件的型号后缀 `f103xb`，它跟 `-DSTM32F103xB` 是配好的一对，选错了向量表就跟芯片对不上。HAL 的源码则是用 `file(GLOB ...)` 收编的：Src 目录下六十一个 `.c`，三个 `_template` 结尾的样本被过滤掉，剩下的五十八个全部参与编译。数量是挺吓人的，咱们别怕，它们中的大部分最后会被链接器扔掉，咱们马上用真数字验证这句话。

链接选项的每一行都有来路。`-T` 把布局的摆放交给链接脚本，咱们下一节专门看它。`-nostartfiles` 不让编译器塞自带的启动文件，启动代码咱们用 ST 的。`-specs=nano.specs` 换的是精简版 C 库（newlib），`-specs=nosys.specs` 把没有操作系统的实情说给 C 库听，系统调用全是空桩——`firmware/system.c` 里那个空空的 `_init` 函数就是给 C 库初始化钩子一个落点，链接的时候它得在场。`-flto` 做的是跨文件优化，`-Wl,--gc-sections` 让链接器把没人引用的段全部扔掉，五十八个源文件编进来、固件只有三 KB 的结果，功劳记在它俩的名下。`-Wl,-Map=STM32F1.map` 顺手送给咱们一份体检报告，咱们待会儿翻它。

咱们在文件末尾还挂了几个自定义动作：让 CMake 编译完自动 `objcopy` 出 `.bin` 并把尺寸表一并打印出来，`make flash` 管的是烧录，`make erase` 管的是整片擦除。咱们把 `make flash` 留到烧录链路一节逐段看。

## 链接脚本：芯片的两块内存，一张地图分完

`firmware/STM32F103C8TX_FLASH.ld` 管的是程序在芯片里住哪儿。咱们在课程总览那一篇，就是讲这门课往哪走的那篇，抄过板子的核心参数，咱们这里正好回来核对：

```ld
MEMORY
{
  RAM   (xrw) : ORIGIN = 0x20000000, LENGTH = 20K
  FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = 64K
}
```

Flash 的六十四 KB 挂在 0x08000000，SRAM 的二十 KB 挂在 0x20000000，咱们拿数据手册，跟板卡目录里登记 RAM 与 Flash 容量的参数文件一核对，核对的结果严丝合缝。咱们要是把表里的一个数写错了，程序就会被摆到芯片根本没有的地方，跑起来就直接没影了。

咱们往下看 `ENTRY(Reset_Handler)`。它声明整个程序的入口是 Reset_Handler，链接器把它写进 ELF 文件的入口字段。咱们后面用 GDB 问 Reset_Handler 的地址，问到的就是同一个数。不过得说清楚，硬件上电的时候并不读这个字段，芯片是从 Flash 最前面的向量表按表取的入口，ENTRY 更多是说给链接器和调试器听的。真正的第一格数据在 SECTIONS 里：

```ld
.isr_vector :
{
  KEEP(*(.isr_vector))
} >FLASH
```

`.isr_vector` 段被 `KEEP` 保卫着放在了 Flash 最前面，免得被当成没用的段扔掉。上一章咱们留了个关子：向量表第 0 项装的还不是函数指针，是栈顶的初值。向量表必须住在 0x08000000 的原因，等这一章末尾咱们用真固件看它头两个词，就全对上了。

再往后的布局咱们顺着读，是一条动线：`.text` 装的是代码和只读数据，三个 init_array 段是 C++ 风格的初始化数组，C 工程也留了一份以防万一。再往下就走到 `.data` 了，咱们在这里停下来细看：

```ld
.data :
{
  _sdata = .;
  *(.data*)
  _edata = .;
} >RAM AT >FLASH
```

咱们看 `.data`：它装的是有初值的全局变量。`>RAM` 说的是它们运行时住 SRAM，`AT >FLASH` 说的是它们的初值得在 Flash 里存一份。一份内容、两个地址——运行地址在 SRAM，装载地址在 Flash，上电后的搬运由启动代码动手，咱们到 GDB 那里再亲眼看它搬。双地址是物理约束逼出来的：Flash 断电能保住内容但写起来慢，变量天天改的活得在 SRAM 干，可 SRAM 一断电就全忘了，所以初值只能寄存在 Flash。`.bss` 段则只占 SRAM 的地盘不占 Flash，零值不用存了，启动代码写进去的就是零。

段两侧那些符号就是搬运的坐标：`_sdata`、`_edata` 划 SRAM 侧的起止，`_sidata` 是 Flash 侧初值的起点，`_sbss`、`_ebss` 划的是清零的地界。链接完它们会变成真地址。段与段的完整含义、堆栈怎么在地图上过日子，这些都是链接与运行时那一章的正题，咱们这里认清地形就行。

## firmware/：复制一百次也不动的公共底座

`firmware/` 这个名字就是它的地位：公共底座。咱们看三样里最有内容的 `system.c`，把时钟的配置读成一张清单：

```c
osc.OscillatorType = RCC_OSCILLATORTYPE_HSI;
osc.PLL.PLLSource = RCC_PLLSOURCE_HSI_DIV2; /* 4MHz  */
osc.PLL.PLLMUL = RCC_PLL_MUL16;             /* 64MHz */
```

咱们把模板的时钟链路读一遍，它全靠芯片内部的 HSI 振荡器：HSI 出厂定在 8 MHz，二分频出来的 4 MHz 送进 PLL，十六倍频之后就到了 64 MHz。后面的一串分频再派下去：HCLK 拿到的是 64 MHz，APB1 慢了半拍，分到了 32 MHz，它的上限是 36 MHz，咱们得留余量。APB2 跑满速的 64 MHz，`FLASH_LATENCY_2` 给 Flash 的访问插两级等待。64 MHz 的 CPU 跑得比 Flash 快，不等它两拍的话，读到的就是旧数据。为什么恰好是两级，咱们到时钟那一章算清楚。

64 这个数咱们要上心，模板的主频就是 64 MHz，咱们别记成 72。课程总览的那一篇说过，这颗芯片的最高频率是 72 MHz，那是配外部晶振 HSE 之后的事了。模板故意用片内的 HSI 顶到 64，图的就是不依赖板上的晶振，没焊晶振的克隆板拿过来也能跑。把 72 MHz 配满的完整时钟树，是启动与时钟那一章的正题。

8 MHz 是咱们要认的另一个数，它的定义住在 `stm32f1xx_hal_conf.h` 里：

```c
#define HSI_VALUE 8000000U /*!< Value of the Internal oscillator in Hz */
```

咱们看 HAL 算频率、排 SysTick，取数的依据全在这页配置里。这页文件的更上面还有一排 `HAL_xxx_MODULE_ENABLED` 宏，咱们用它控制哪些外设驱动参与编译，眼下这些开关全都是开的。所以那五十八个 HAL 源文件一个不落全编了进来，扔活的活儿交给了链接器。

`system.c` 末尾咱们还能看到两个短函数，值得咱们各看一眼。`_init` 是空的，前面说过它是 C 库的钩子。`SysTick_Handler` 的函数体只有一句 `HAL_IncTick()`，这是上一章函数指针伏笔的第一次回收：这个函数咱们从来不写一行代码去调用它，是硬件按向量表在 SysTick 中断时调的。咱们后面在反汇编里能看到，它编出来的就是一条跳转。

## main.c：二十四行代码，每一行都踩在前面的伏笔上

```c
int main() {
  HAL_Init();
  SystemClock_Config();

  GPIO_InitTypeDef def;
  def.Mode = GPIO_MODE_OUTPUT_PP;
  def.Pin = GPIO_PIN_13;
  def.Speed = GPIO_SPEED_FREQ_LOW;
  def.Pull = GPIO_PULLDOWN;
  __HAL_RCC_GPIOC_CLK_ENABLE();
  HAL_GPIO_Init(GPIOC, &def);

  HAL_GPIO_WritePin(GPIOC, GPIO_PIN_13, GPIO_PIN_SET);

  while (1) {
    HAL_Delay(1000);
    HAL_GPIO_TogglePin(GPIOC, GPIO_PIN_13);
  }
}
```

咱们逐行走。`HAL_Init()` 把 SysTick 排成了 1 毫秒一次的中断，`HAL_Delay` 数秒靠的就是它，中断那一章咱们再把心跳表逐个零件看清楚。接着上场的 `SystemClock_Config()`，把时钟从上电默认的 HSI 8 MHz，切到刚才配好的 64 MHz。

然后是配置 PC13 的四行：推挽输出、13 号脚、低速。那行 `def.Pull = GPIO_PULLDOWN` 咱们多看一眼，它在撒谎——上拉下拉的配置在 F1 的 HAL 里只写在输入模式的分支里，咱们这是输出模式，这个值传了等于没传。咱们读工程代码时常会遇到“写了但不生效”的字段，能认出它们的就不会被带偏。

`__HAL_RCC_GPIOC_CLK_ENABLE()` 展开就是往 RCC 的 APB2ENR 寄存器写，把 GPIOC 对应的位设成 1。ST 的外设默认都睡着，时钟没开的话，写它的寄存器等于白写，这层上电再说话的门道，内存系统那一章咱们对着地址再看一遍。`HAL_GPIO_Init` 照着表里的值去改 GPIOC 的配置寄存器，PC13 从此就是输出脚了。

`HAL_GPIO_WritePin(GPIOC, GPIO_PIN_13, GPIO_PIN_SET)` 把脚拉到了高电平。课程总览的那一篇交代过，这盏灯是低电平点亮的，所以咱们把这一行读作开局把灯拉灭，从已知的灭状态起跑。往后就是主循环了，咱们让它睡 1 秒、翻转一次，再睡再翻转地循环下去。

上一章咱们手写过 `gpio->BSRR = 1u << (13u + 16u)`，也手算过 BSRR 在结构体里的偏移是 0x10。现在咱们把真固件里的 `HAL_GPIO_WritePin` 反汇编出来看：

```console
$ arm-none-eabi-objdump -d build/STM32F1.elf | sed -n '/<HAL_GPIO_WritePin>:/,/^$/p'
080005b0 <HAL_GPIO_WritePin>:
 80005b0:	b902      	cbnz	r2, 80005b4 <HAL_GPIO_WritePin+0x4>
 80005b2:	0409      	lsls	r1, r1, #16
 80005b4:	6101      	str	r1, [r0, #16]
 80005b6:	4770      	bx	lr
```

咱们数下来一共是四条指令。头一条 `cbnz` 看的是引脚状态，置位的话就直接把引脚掩码写下去，复位的话就把掩码用 `lsls` 左移 16 位再写。写进低 16 位的效果是置位，写进高 16 位就成了清零，跟咱们上一章手写的是同一招。末尾的 `str r1, [r0, #16]`，偏移 16 正是 offsetof 算出来的 0x10，编译器又把结构体布局直接编进了指令。上一章在电脑上算的地址，这一章在真固件里见着了全貌。

## 复制起步：新工程的第一条命令是 cp -r

模板为什么叫黄金模板？因为后面每一章的示例工程都从它复制起步，复制带走的不是那二十四行点灯代码，是整套验证过的骨架：交叉编译怎么配、程序怎么摆进内存、烧录调试怎么接，这些一次配错就够折腾半天的事，模板里已经配好、也验证过了。README 里写死的约定，咱们照着走一遍：

```bash
cp -r project/0_template project/01_blink
rm -rf project/01_blink/build   # 旧产物别带走
```

咱们把 `build/` 删干净是有原因的，因为 `CMakeCache.txt` 里记着上一次配置的绝对路径，带着旧缓存搬到新目录的话，CMake 会拿着旧的路径找不到北。复制完动笔的地方不多，咱们按顺序过一遍。头一处改的是目录名，用两位编号加主题的样式，咱们拿 `01_blink` 当例子。`CMakeLists.txt` 里的 `project(STM32F1 ...)` 要改成新名字，产物名也跟着它变了——改了它就得同步改调试配置里的 elf 名，不然 F5 就找不到文件了。`main.c` 整个换成新示例的逻辑。用到新外设的时候，去 `stm32f1xx_hal_conf.h` 把对应模块的开关打开。`firmware/` 三样没有特别的理由就不要动，时钟和内存地图一旦改了，前面验证过的行为就未必还成立。

## 配套三件：自检、调试配置、板卡资料

黄金模板这一篇带着的三件配套：自检脚本、调试配置、板卡资料，咱们挨个验一遍。

咱们头一件验 `tools/check.sh`，工具链、依赖、从零编译的一串检查，它一次替咱们查完。咱们真跑：

```console
$ ./tools/check.sh
== 1/3 工具链 ==
  ok: arm-none-eabi-gcc
  ok: cmake
  ok: make
  ok: openocd
== 2/3 依赖 ==
  ok: third_party/STM32CubeF1
== 3/3 干净编译 ==
...（这里夹着四条 HAL 的 unused parameter 警告，从 stderr 漏进来的，逐字略去）...
   text	   data	    bss	    dec	    hex	filename
   3012	     12	      4	   3028	    bd4	/tmp/tmp.Ggqcx6XOTF/STM32F1.elf
[PASS] 模板从零编出固件,自检通过
```

有个细节咱们多看一眼：第三步的编译输出被脚本丢进了 /dev/null，不过 stderr 还是漏得出来的，咱们照样能在屏幕上看到警告，它们是 HAL 源码自带的，不是咱们的代码有毛病。自检的本体在一个临时目录里从零配置、从零编译，编完了连产物一起删掉，只留尺寸表给咱们看。以后哪天咱们觉得环境不对劲了，就把它跑一遍：三步里断在了哪一步，问题就藏在了哪一步。

第二件咱们看 `.vscode/launch.json`，VS Code 的 Cortex-Debug 靠它找到一切：

```json
{
    "name": "STM32 Debug",
    "type": "cortex-debug",
    "request": "launch",
    "servertype": "openocd",
    "executable": "build/STM32F1.elf",
    "configFiles": [
        "interface/stlink.cfg",
        "target/stm32f1x.cfg"
    ],
    "runToEntryPoint": "main"
}
```

`type` 指定的是 Cortex-Debug 扩展，`servertype` 让它背后拉起来的就是 OpenOCD，`executable` 指向带符号的 `.elf`（调试要符号，烧录用的是 `.bin`，咱们别把它俩弄混），`runToEntryPoint` 让程序一启动就停在了 main。咱们专门核对了一件容易含糊的事，`configFiles` 里两份配置的出处。答案是它俩的住处不在工程里，OpenOCD 装好了就躺在系统里，在本机的住处是 `/usr/share/openocd/scripts/`，咱们真跑加载验证过：

```console
$ openocd -f interface/stlink.cfg -f target/stm32f1x.cfg -c "echo CONFIG_LOADED_OK" -c shutdown
Open On-Chip Debugger 0.12.0-01004-g9ea7f3d64-dirty (2026-08-27-22:55)
Licensed under GNU GPL v2
For bug reports, read
	http://openocd.org/doc/doxygen/bugs.html
Info : auto-selecting first available session transport "hla_swd". To override use 'transport select <transport>'.
Info : The selected transport took over low-level target control. The results might differ compared to plain JTAG/SWD
CONFIG_LOADED_OK
shutdown command invoked
```

更妙的是，咱们翻 CMakeLists 会看到 `make flash` 用的正是同一对配置文件。F5 和 make flash 是同一条物理链路上的两个入口，都走 ST-Link 的 SWD 线进芯片。

咱们再看第三件。它的家不在模板里，在仓库另一处的板卡目录，它的名字叫 [boards/STM32F103C8T6_BluePill](https://github.com/Awesome-Embedded-Learning-Studio/ST-Forge/tree/main/boards/STM32F103C8T6_BluePill)。眼下它的样子是一张户口卡，`board_defconfig` 里写的就是两行数：RAM 二十 KB 和 Flash 六十四 KB，咱们拿它跟链接脚本一对，全都对上了。引脚速查、接线、电源、采购这些实用的资料，暂住在环境篇的硬件附录（[WSL 线](../1_env_setup/wsl/appendix_hardware)、[Windows 线](../1_env_setup/win/appendix_hardware)）。板卡资料单独立目录的用意值得记下：哪天咱们换一块板子，换的只是板卡资料，工程骨架就纹丝不动了。

咱们顺带交代 `chmod_usb.sh`：WSL 路线每次用调试器之前得放开 ST-Link 的 USB 权限，它干的就是这个活，用法和 usbipd 那套操作环境篇编译烧录一篇（[WSL 线](../1_env_setup/wsl/04_build_and_flash)、[Windows 线](../1_env_setup/win/04_build_and_flash)）讲全了，咱们不重讲。

## 编译链路：cmake 生成的那一堆，make 跑的那一遍

操作命令环境篇都教过了，这里咱们看两条命令背后各干了什么。咱们把 build 删干净从零来一遍：

```console
$ rm -rf build
$ cmake -B build
-- The C compiler identification is GNU 16.2.0
-- The ASM compiler identification is GNU
-- Found assembler: /usr/sbin/arm-none-eabi-gcc
-- Detecting C compiler ABI info
-- Detecting C compiler ABI info - done
-- Check for working C compiler: /usr/sbin/arm-none-eabi-gcc - skipped
-- Detecting C compile features
-- Detecting C compile features - done
-- Configuring done (0.2s)
-- Generating done (0.0s)
-- Build files have been written to: /home/charliechen/ST-Forge/project/0_template/build
```

这一步的名字叫配置，咱们连一个 `.c` 都还没编。CMake 干的是检测交叉编译器的活，输出里前三行认的是 GCC 和汇编器，再往下解析 CMakeLists、生成给 make 用的东西。咱们看看生成了什么：

| 文件 | 干什么 |
| --- | --- |
| Makefile | 168 KB，make 照它干活 |
| CMakeCache.txt | 配置结果缓存，记录每个选项与路径 |
| compile_commands.json | 70 KB，每个源文件按什么参数编 |

目录里还有 cmake_install.cmake 和 CMakeFiles/ 的工作区，日常咱们用不上。表里值得单独认识的是 `compile_commands.json`，它把六十二个源文件各自的完整编译命令记成一张表，VS Code 的 clangd 靠它才知道头文件从哪找、宏怎么定义，咱们写代码时的跳转和补全全靠它喂。

接下来 make 上场了，咱们跑 `cmake --build build`，等价于进目录敲 make 的老办法：

```console
$ cmake --build build
[  1%] Building C object CMakeFiles/STM32F1.elf.dir/main.c.obj
[  3%] Building C object CMakeFiles/STM32F1.elf.dir/firmware/system.c.obj
[  4%] Building C object CMakeFiles/STM32F1.elf.dir/home/charliechen/ST-Forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Source/Templates/system_stm32f1xx.c.obj
[  6%] Building ASM object CMakeFiles/STM32F1.elf.dir/home/charliechen/ST-Forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Source/Templates/gcc/startup_stm32f103xb.s.obj
...（省略五十八个 HAL 源文件的 Building 行，从 7% 一路排到 98%，中间还夹着两组从 stderr 漏出的 unused parameter 警告，同样逐字略去）...
[100%] Linking C executable STM32F1.elf
Generating STM32F1.bin
   text	   data	    bss	    dec	    hex	filename
   3012	     12	      4	   3028	    bd4	/home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf
[100%] Built target STM32F1.elf
```

开头四个对象正是咱们明写的那四样源文件，然后是 HAL 的五十八个，一共凑成了六十二个编译单元，最后链接出了 ELF、剥出 BIN，尺寸表也是它打印的。尺寸表咱们逐列认：

| 列 | 本工程的值 | 进哪块内存 |
| --- | --- | --- |
| text | 3012 | Flash（代码加只读数据） |
| data | 12 | 两头都占：初值在 Flash，运行在 SRAM |
| bss | 4 | 只占 SRAM |

五十八个 HAL 源文件全都编了进来，Flash 却一共只被吃掉了 3024 字节（text 加 data，也是 `.bin` 在磁盘上的精确大小），占 64 KB 的 4.6%。功劳在 `-ffunction-sections -fdata-sections` 加 `--gc-sections` 加 `-flto` 这套选项的配合上：每个函数自带一个段，链接器顺着引用关系把没人用的全扔了。咱们再拿段表核对一遍数字：

```console
$ arm-none-eabi-objdump -h build/STM32F1.elf

build/STM32F1.elf:     file format elf32-littlearm

Sections:
Idx Name          Size      VMA       LMA       File off  Algn
  0 .isr_vector   0000010c  08000000  08000000  00001000  2**0
                  CONTENTS, ALLOC, LOAD, READONLY, DATA
  1 .text         00000ab8  0800010c  0800010c  0000110c  2**2
                  CONTENTS, ALLOC, LOAD, READONLY, CODE
  2 .data         0000000c  20000000  08000bc4  00002000  2**2
                  CONTENTS, ALLOC, LOAD, DATA
  3 .bss          00000004  2000000c  08000bd0  0000200c  2**2
                  ALLOC
...（后面还有 .comment、.ARM.attributes 和八个 .debug_* 段，VMA 全是 0、不占芯片内存，逐字略去）...
```

咱们看 `.data` 那一行：VMA 是 0x20000000，SRAM 的地址，LMA 记的是 0x08000bc4，Flash 的地址，链接脚本里那句 `>RAM AT >FLASH` 生成的两个地址，就这么并排躺在段表里。咱们把 `.isr_vector` 的 268 字节和 `.text` 的 2744 字节加起来，正好凑成了 3012，也就是 text 那一栏的数。SRAM 那边此刻只住了 16 字节（data 加 bss），离 20 KB 的上限远得很，不过眼下跑的只是呼吸灯，以后堆上了外设缓冲区，咱们再回来对一遍表。

那 12 字节 data 里住着谁？咱们翻 CMake 顺手生成的体检报告 `STM32F1.map`：

```text
.data           0x20000000        0xc load address 0x08000bc4
                0x20000000                        _sdata = .
 *(.data*)
 .data.SystemCoreClock
                0x20000000        0x4 CMakeFiles/STM32F1.elf.dir/home/charliechen/ST-Forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Source/Templates/system_stm32f1xx.c.obj
                0x20000000                SystemCoreClock
 .data.uwTickFreq
                0x20000004        0x1 CMakeFiles/STM32F1.elf.dir/home/charliechen/ST-Forge/third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal.c.obj
                0x20000004                uwTickFreq
 *fill*         0x20000005        0x3
 .data.uwTickPrio
                0x20000008        0x4 CMakeFiles/STM32F1.elf.dir/home/charliechen/ST-Forge/third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal.c.obj
                0x20000008                uwTickPrio
                0x2000000c                        _edata = .
...（中间夹着一个零长度的 .igot.plt 段，两行略去）...
.bss            0x2000000c        0x4 load address 0x08000bd0
                0x2000000c                        _sbss = .
 *(.bss*)
 .bss.uwTick    0x2000000c        0x4 CMakeFiles/STM32F1.elf.dir/home/charliechen/ST-Forge/third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal.c.obj
                0x2000000c                uwTick
```

`SystemCoreClock` 是全局的系统频率变量，`uwTick` 是 HAL 数毫秒的计数器，`SysTick_Handler` 每毫秒调的 `HAL_IncTick` 加的就是它，中间那 3 字节的 *fill*，是把 uwTickFreq 垫齐到 4 字节边界的填充。咱们开篇问的“每个文件是什么”，到 map 里就成了“每个变量住哪个门牌”，它以后是咱们核对内存的家常工具。

## 烧录链路：make flash 背后的四步

`.bin` 有了，接下来咱们把它写进芯片。`make flash` 展开成的是一条 OpenOCD 命令，咱们逐段看：

```console
$ make flash
openocd -f interface/stlink.cfg -f target/stm32f1x.cfg \
        -c "program STM32F1.bin verify reset exit 0x08000000"
```

两个 `-f` 各加载了一份配置，来源咱们在配套三件里核对过：`interface/stlink.cfg` 认的是调试器，告诉 OpenOCD 前面挂的是 ST-Link、走 SWD 传输，`target/stm32f1x.cfg` 认的是目标芯片，F1 的 Flash 怎么解锁、按什么页结构擦写，全记在了它身上。引号里的 `program` 命令是真正干活的主力，咱们把它的关键词一个个数过去：

| 关键词 | 它干什么 |
| --- | --- |
| `program STM32F1.bin` | 把 bin 按地址写进 Flash。动手前 OpenOCD 把芯片停机（halt），CPU 不停着还在取指令，Flash 写入会跟它打架。写之前还得擦一遍，Flash 只能整页擦成全 1 再改写 |
| `verify` | 写完再读回来逐字节比对，烧漏一个字节当场报出来 |
| `reset` | 复位芯片，让它从向量表重新出发，新固件跑起来 |
| `exit` | OpenOCD 收摊退出，把 ST-Link 松手 |

末尾的 `0x08000000` 是写入起始地址，跟链接脚本里 Flash 的起点是同一个数。烧录成功的样张——`Programming Started`、`Programming Finished`、`Verified OK` 那几行——环境篇编译烧录一篇贴过，咱们不重复贴。老实交代：这一段笔者没法在本机上真跑，得等咱们把 ST-Link 接到板子上再兑现，操作步骤与失败排查都收在环境篇的那篇里，USB 权限、BOOT0 跳线、充电线不是数据线那类的事故，那边也讲过了。

## 板上验收：把预期写清楚，验证在板子上

咱们把预期现象写清楚，免得真跑出来对不上的时候，咱们都不知道从哪查起。

咱们接好 SWDIO、SWCLK、3.3 V、GND 四根线，接法照着环境篇的硬件附录来，再把 BOOT0 拨到 0 的位置，烧录成功之后芯片自动就复位了。预期看到的是：PC13 那盏板载灯头一秒是灭的，然后亮一秒、灭一秒地循环。为什么开局是灭的？main 里那行 `GPIO_PIN_SET` 干的就是把灯拉灭的活，咱们前面读过它。要是灯纹丝不动的话，咱们回头查三处：BOOT0 的位置是不是在 0，烧录的输出里有没有 `Verified OK`，板子的供电有没有到位。

有两句实话咱们得垫在这里。头一句讲的是“呼吸”：课程地图给黄金模板这一篇起的站名叫会呼吸的工程，眼下这版呼吸是软件延时版的方波，亮灭之间没有渐变的过渡。真正的呼吸得用 PWM 调占空比，让灯渐亮渐灭地呼吸，定时器那一章咱们拿 PWM 版回来跟这版对照。另一句讲的是串口：模板的代码到现在还没碰过 USART，板上的 micro-USB 口接的也不是串口，课程总览的那一篇交代过，它接的是 USB 外设。咱们想读回一行 hello 的话，得把 USART 配起来、把 printf 的输出重定向过去，那是串口外设那一章的正题，这一行咱们到时候补上。板上还有三样验收：灯的节奏、烧录的校验、后面 GDB 的断点，不拿板子就都验不了，笔者在本机上能给的是预期，不是已经跑过的结果。

## 第一次 GDB：进 main 之前，芯片干了些什么

调试器在咱们课程里是头一回进场，咱们干一件只有它能干的事：在进 main 之前把芯片拦下来。从不需要板子的部分做起，GDB 光凭着 ELF 文件就能问出符号的地址：

```console
$ arm-none-eabi-gdb -batch build/STM32F1.elf \
    -ex "info address Reset_Handler" -ex "info address main" -ex "info address _estack"
Python Exception <class 'ImportError'>: cannot import name 'INTENSITY_BOLD' from '_gdb' (unknown location)
arm-none-eabi-gdb: warning: 
Could not load the Python gdb module from `/usr/share/gdb/python'.
Limited Python support is available from the _gdb module.
Suggest passing --data-directory=/path/to/gdb/data-directory.
Symbol "Reset_Handler" is at 0x80001d4 in a file compiled without debugging.
Symbol "main" is at 0x800010c in a file compiled without debugging.
Symbol "_estack" is at 0x20005000 in a file compiled without debugging.
```

开头那几行 Python 告警是本机 gdb 的老毛病，跟咱们的固件没关系，往后咱们每次起 gdb 都会见到它。咱们看后面三行：Reset_Handler 的地址是 0x080001d4，main 的地址是 0x0800010c，栈顶的值是 0x20005000——SRAM 的末尾，正好是链接脚本里 `ORIGIN(RAM) + LENGTH(RAM)` 算出来的数。断点咱们也真能下得去：

```console
$ arm-none-eabi-gdb -batch build/STM32F1.elf -ex "break Reset_Handler" -ex "break main"
...（同一串 Python 告警，略去）...
Breakpoint 1 at 0x80001d4
Breakpoint 2 at 0x8000112
```

接下来咱们要真停住芯片就得把 ST-Link 接到板子上，这一步的验证归板上那一层。咱们的走法是这样：在 VS Code 里把断点下在 Reset_Handler，再按 F5 就把会话启动了。launch.json 的默认行为是停在 main，咱们把拦截面提到了 Reset_Handler，它跑在 main 的前面。断点停下来的样子、单步的键位、看变量的面板，环境篇的调试一篇带着咱们走过，咱们不重讲，只讲停住之前发生了什么。接下来的这段反汇编才是正主，咱们拿它看个明明白白：

```console
$ arm-none-eabi-objdump -d --start-address=0x080001d4 --stop-address=0x0800021c build/STM32F1.elf

build/STM32F1.elf:     file format elf32-littlearm


Disassembly of section .text:

080001d4 <Reset_Handler>:
 80001d4:	f7ff fffc 	bl	80001d0 <SystemInit>
 80001d8:	480b      	ldr	r0, [pc, #44]	@ (8000208 <LoopFillZerobss+0xe>)
 80001da:	490c      	ldr	r1, [pc, #48]	@ (800020c <LoopFillZerobss+0x12>)
 80001dc:	4a0c      	ldr	r2, [pc, #48]	@ (8000210 <LoopFillZerobss+0x16>)
 80001de:	2300      	movs	r3, #0
 80001e0:	e002      	b.n	80001e8 <LoopCopyDataInit>

080001e2 <CopyDataInit>:
 80001e2:	58d4      	ldr	r4, [r2, r3]
 80001e4:	50c4      	str	r4, [r0, r3]
 80001e6:	3304      	adds	r3, #4

080001e8 <LoopCopyDataInit>:
 80001e8:	18c4      	adds	r4, r0, r3
 80001ea:	428c      	cmp	r4, r1
 80001ec:	d3f9      	bcc.n	80001e2 <CopyDataInit>
 80001ee:	4a09      	ldr	r2, [pc, #36]	@ (8000214 <LoopFillZerobss+0x1a>)
 80001f0:	4c09      	ldr	r4, [pc, #36]	@ (8000218 <LoopFillZerobss+0x1e>)
 80001f2:	2300      	movs	r3, #0
 80001f4:	e001      	b.n	80001fa <LoopFillZerobss>

080001f6 <FillZerobss>:
 80001f6:	6013      	str	r3, [r2, #0]
 80001f8:	3204      	adds	r2, #4

080001fa <LoopFillZerobss>:
 80001fa:	42a2      	cmp	r2, r4
 80001fc:	d3fb      	bcc.n	80001f6 <FillZerobss>
 80001fe:	f000 fcab 	bl	8000b58 <__libc_init_array>
 8000202:	f7ff ff83 	bl	800010c <main>
 8000206:	4770      	bx	lr
 8000208:	20000000 	.word	0x20000000
 800020c:	2000000c 	.word	0x2000000c
 8000210:	08000bc4 	.word	0x08000bc4
 8000214:	2000000c 	.word	0x2000000c
 8000218:	20000010 	.word	0x20000010
```

咱们把这段当预告片看。打头的指令是 `bl SystemInit`，可 SystemInit 在这颗 F103 的小容量片上，编出来的就一条返回指令，咱们单独验过它：

```console
$ arm-none-eabi-objdump -d build/STM32F1.elf | sed -n '/<SystemInit>:/,/^$/p'
080001d0 <SystemInit>:
 80001d0:	4770      	bx	lr
 80001d2:	bf00      	nop
```

一个什么都没干的空函数，末尾的 nop 只是填充对齐用的垫字。时钟其实是 main 里咱们自己调 `SystemClock_Config` 配的。为什么 ST 留了个空壳 SystemInit、别的型号上它又干什么活，这个疑问咱们记下来，启动那一章会给咱们算清楚。

搬运的部分，咱们跟着启动代码走：`ldr r0` 到 `ldr r2` 装进来的三个数 `0x20000000`、`0x2000000c`、`0x08000bc4`，咱们看着眼熟得很，就是段表里 `.data` 的 VMA 起点、VMA 终点、LMA 起点。这里咱们补一句读汇编的门道：`ldr` 注记里印的 `@ (8000208 <LoopFillZerobss+0xe>)` 是字面池的地址。真正的值住在末尾那五行 `.word` 里，0x8000208 那里存的就是 0x20000000。链接脚本里的那些符号，被链接器填成了真地址，启动代码拿着它们把 Flash 里的 12 字节初值抄进 SRAM。接着它拿 0x2000000c 到 0x20000010 的区间，把 `.bss` 段的每个字都写成零。最后 `__libc_init_array` 调 C 库的初始化钩子，`_init` 的主人就是它，`bl main`，咱们的二十四行这才登场。main 返回了就 `bx lr` 跳回去，Reset_Handler 后面没有下家了，实际上等于停在原地。所以说嵌入式程序不该从 main 返回。

咱们还有一处要跟上一章对榫：把向量表头两个词抠出来。

```console
$ arm-none-eabi-objdump -s -j .isr_vector build/STM32F1.elf | head -6

build/STM32F1.elf:     file format elf32-littlearm

Contents of section .isr_vector:
 8000000 00500020 d5010008 1d020008 1d020008  .P. ............
 8000010 1d020008 1d020008 1d020008 00000000  ................
```

第 0 个词咱们按小端读回来正好是 `0x20005000`，栈顶的值。第 1 个词 d5010008 的小端读数是 0x080001d5，正是 Reset_Handler 的地址再或上一个 1，这 1 位是 Thumb 的标记，提醒内核按 Thumb 的指令集跳过去，细节咱们留给处理器本体那一章讲。再往后的 NMI、HardFault 一路都指到 0x0800021d，那是 Default_Handler 的入口挂上同一个标记，它的工作是原地转圈等调试器。咱们自己的 SysTick_Handler 也是向量表里的一项，编出来的就一条跳转指令：

```console
$ arm-none-eabi-objdump -d build/STM32F1.elf | sed -n '/<SysTick_Handler>:/,/^$/p'
080001cc <SysTick_Handler>:
 80001cc:	f000 b864 	b.w	8000298 <HAL_IncTick>
```

每毫秒的调用里，它的全部动作就是一条跳到 HAL_IncTick 的 `b.w`，firmware 那里咱们说过的跳转，到这兑现了。

上一章结尾留的那个关子，到这就兑现了：向量表第 0 项真不是函数指针，是栈顶的初值。芯片上电的第一个动作不是执行代码。硬件把 0x20005000 装进了栈指针，跳到 Reset_Handler 排的是第二个动作。从 0x20005000 到 main 之间的每一步，咱们今天全都看见坐标了，至于每条指令的完整含义，启动那一章咱们回来逐行读。

补一句调试的实话：咱们自己的代码编译时没带 `-g`，咱们刚才下断点没受影响，符号是全都在的，可行号级的单步和看变量就会抓瞎。段表里那几个 `.debug_` 段是 newlib 的 memset 碎片捎带来的，帮不上咱们的代码。咱们要细调试的话，就按环境篇调试篇的办法临时换 `-O0 -g3` 重编。

## 合上文档，自检一下

咱们合上文档、不查资料，各自答一遍下面的问题：

- 五十八个 HAL 源文件全编进来，Flash 为什么只占 4.6%，是哪三个选项在起作用？
- 链接脚本里 `.data` 为什么有两个地址，各是干什么的？
- SystemInit 是空的，64 MHz 到底在哪配上的？
- 板载灯开局为什么是灭的？
- 向量表头两个词各装着什么？

然后咱们动一次手，用不着板子的部分：把 `./tools/check.sh` 跑一遍，三步全过了咱们就踏实了，再用 `arm-none-eabi-gdb -batch build/STM32F1.elf` 问一遍 Reset_Handler 和 main 的地址，跟咱们前面用 GDB 查到的对个数。有板子的朋友多走两步：make flash 烧进去验收灯的节奏，按 F5 把断点下在了 Reset_Handler，亲眼看一看 GDB 停在 main 之前的样子。哪一问答不上来的话，就翻回上面相应的段落再读一遍，问题跟小节是一一对应的。

::: tip 三层验证
- 🖥 电脑：从零配置编译到 GDB 离线查符号，本章这些咱们全部真跑贴真输出。
- 🔬 模拟器：咱们在 micro-forge 仿真里验证，本章没进场，处理器本体开工后成为主力。
- 🔌 真板：烧录、灯的节奏、断点停住 Reset_Handler 与 main，这三样咱们得拿板子完成。
:::

---

序章四步到这就走完了，认芯片、搭环境、补 C 的硬件侧面、把黄金模板解剖着跑起来，一样一样都落了地。模板从此是咱们的起跑线，后面咱们每个示例工程都从它复制起步。真正的架构主线下一站开工——咱们回到这颗处理器本身，把 R0 到 R15 一个个地认清，流水线怎么转、一条指令怎么从 Flash 走到寄存器，咱们处理器本体那一章见。
